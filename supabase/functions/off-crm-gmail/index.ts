const ORIGIN="https://junglepark42-cmd.github.io";
const SENDER="junglepark42@gmail.com";
const headers={"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
const env=(k:string)=>Deno.env.get(k)||"";
const valid=(s:string)=>/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(s);
const opted=(p:any)=>{const d=p.details||{};return [d.do_not_contact,d.unsubscribed,d.opt_out,d.email_opt_out].some(x=>x===true||x==="true")||(d.tags||[]).some((t:string)=>/désinscrit|desinscrit|ne pas contacter|opt.out|opposition/i.test(String(t)));};
function base64(s:string){const bytes=new TextEncoder().encode(s);let raw="";for(const b of bytes)raw+=String.fromCharCode(b);return btoa(raw);}
function rawMail(to:string,subject:string,body:string){return base64(["From: Jungle Park <"+SENDER+">","To: "+to,"Subject: =?UTF-8?B?"+base64(subject)+"?=","MIME-Version: 1.0","Content-Type: text/plain; charset=UTF-8","Content-Transfer-Encoding: base64","",base64(body).match(/.{1,76}/g)?.join("\r\n")||""].join("\r\n")).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");}
async function googleToken(){const r=await fetch("https://oauth2.googleapis.com/token",{method:"POST",body:new URLSearchParams({client_id:env("OFF_GMAIL_CLIENT_ID"),client_secret:env("OFF_GMAIL_CLIENT_SECRET"),refresh_token:env("OFF_GMAIL_REFRESH_TOKEN"),grant_type:"refresh_token"})});if(!r.ok)throw Error("Autorisation Gmail à renouveler.");const j=await r.json();if(!j.access_token)throw Error("Autorisation Gmail indisponible.");return j.access_token;}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{headers});
 if(req.method!=="POST")return reply({error:"Méthode refusée"},405);
 const auth=req.headers.get("authorization")||"";
 if(!auth.startsWith("Bearer "))return reply({error:"Connexion requise"},401);
 const api=env("SUPABASE_URL"),key=env("SUPABASE_ANON_KEY");
 const dbHeaders={apikey:key,Authorization:auth,"Content-Type":"application/json",Prefer:"return=representation"};
 const db=async(path:string,init:RequestInit={})=>{const r=await fetch(api+"/rest/v1/"+path,{...init,headers:dbHeaders});if(!r.ok)throw Error("Base de données indisponible ("+r.status+")");return await r.json();};
 const one=async(path:string)=>{const arr=await db(path);return arr[0];};
 const patch=async(table:string,id:string,v:number,data:any)=>{const rows=await db(table+"?id=eq."+encodeURIComponent(id)+"&off_version=eq."+v,{method:"PATCH",body:JSON.stringify(data)});return rows.length===1?rows[0]:null;};
 try{
  const user=await fetch(api+"/auth/v1/user",{headers:{apikey:key,Authorization:auth}});if(!user.ok)return reply({error:"Session invalide"},401);
  const u=await user.json();const allowed=await db("off_crm_access?select=email");
  if(!allowed.some((e:any)=>e.email===String(u.email||"").toLowerCase()))return reply({error:"Accès non autorisé"},403);
  const input=await req.json();
  const configured=["OFF_GMAIL_CLIENT_ID","OFF_GMAIL_CLIENT_SECRET","OFF_GMAIL_REFRESH_TOKEN"].every(k=>!!env(k));
  if(input.action==="status")return reply({configured,sender:SENDER});
  if(input.action!=="send")return reply({error:"Action inconnue"},400);
  if(!configured)return reply({error:"La boîte Gmail doit être autorisée une première fois."},503);
  const campaignId=String(input.campaign_id||""),partnerId=String(input.partner_id||"");
  const c=await one("off_crm_campaigns?id=eq."+encodeURIComponent(campaignId)+"&select=*");
  if(!c||!Array.isArray(c.targets))return reply({error:"Campagne introuvable"},404);
  const t=c.targets.find((x:any)=>x.partnerId===partnerId);if(!t)return reply({error:"Contact non sélectionné"},400);
  if(t.mail?.state)return reply({error:"Envoi déjà traité ou en attente de vérification",state:t.mail.state},409);
  const p=await one("off_partenaires?id=eq."+encodeURIComponent(partnerId)+"&select=*");
  const email=String(p?.email||"").trim().toLowerCase();
  if(!valid(email)||opted(p))return reply({error:"Contact sans adresse valide ou opposé aux envois"},400);
  if(c.targets.some((x:any)=>x.mail?.email===email))return reply({error:"Adresse déjà traitée dans cette campagne"},409);
  const subject=String(c.filters?.mail?.subject||"").trim(),body=String(c.filters?.mail?.body||"").trim();
  if(!subject||!body||subject.length>180||body.length>20000||/[\r\n]/.test(subject))return reply({error:"Objet ou message invalide"},400);
  if(input.subject!==subject||input.body!==body)return reply({error:"Le brouillon a changé, vérifier le message avant de relancer."},409);
  const token=await googleToken();
  const stamp=new Date().toISOString();
  const mail={state:"sending",email,date:stamp,subject};
  const claimed=await patch("off_crm_campaigns",campaignId,c.off_version,{targets:c.targets.map((x:any)=>x.partnerId===partnerId?{...x,mail}:x)});
  if(!claimed)return reply({error:"Campagne modifiée ailleurs, recharge avant envoi"},409);
  let result:any;let state="unknown";let messageId="";
  try{const r=await fetch("https://gmail.googleapis.com/gmail/v1/users/"+encodeURIComponent(SENDER)+"/messages/send",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({raw:rawMail(email,subject,body+"\n\nSi vous ne souhaitez plus recevoir nos informations, répondez simplement à ce message.")})});
   if(r.ok){result=await r.json();messageId=String(result.id||"");if(messageId)state="sent";}
   else if(r.status>=400&&r.status<500)state="rejected";
  }catch{ /* Ambiguous request: never automatically retry. */ }
  let saved=false;
  for(let i=0;i<3;i++){const latest=await one("off_crm_campaigns?id=eq."+encodeURIComponent(campaignId)+"&select=*");if(!latest)break;const done=await patch("off_crm_campaigns",campaignId,latest.off_version,{targets:latest.targets.map((x:any)=>x.partnerId===partnerId?{...x,mail:{...mail,state,message_id:messageId}}:x)});if(done){saved=true;break;}}
  if(state!=="sent"||!saved)return reply({error:"Envoi non confirmé : vérifier Gmail avant tout nouvel envoi.",state,recorded:saved},409);
  let history=false;
  try{for(let i=0;i<3;i++){const latest=await one("off_partenaires?id=eq."+encodeURIComponent(partnerId)+"&select=*");if(!latest)break;const interactions=latest.interactions||[];if(interactions.some((x:any)=>x.message_id===messageId)){history=true;break;}const event={id:crypto.randomUUID(),type:"email",topic:"Campagne : "+c.name,date:stamp.slice(0,10),notes:subject+" — "+body,message_id:messageId,direction:"sortant",source_url:"https://mail.google.com/mail/u/0/#sent/"+encodeURIComponent(messageId)};const done=await patch("off_partenaires",partnerId,latest.off_version,{interactions:[...interactions,event],lastcontact:stamp.slice(0,10)});if(done){history=true;break;}}}catch{}
  return reply({sent:true,history});
 }catch{return reply({error:"Opération indisponible. Aucun nouvel essai automatique."},503);}
});