# Jungle Park OFF V4 — Organisation et agenda
## Règles convenues le 29 décembre 2026
- Créneaux OFF de référence les lundis et mardis, hors vacances scolaires de l'académie de Lyon (zone A). Matin 10:00–12:30 : administration, développement, commercial ; après-midi 13:00–16:00 : préparation, opérationnel, maintenance et rendez-vous. Toujours modifiable : aucun blocage en cas d'exception.
- 5h30 par journée, 11h par semaine et par personne (capacité théorique, hors absences et exploitation).
- Hervé : finances, technique, applications et stratégie. Constance : administratif, RH et événements. Inès : commercial/partenariats, Jungle Fest ; préparation des anniversaires le mardi après-midi (mission secondaire), suivi stagiaire. Anniversaires à domicile : Inès + Constance. Choral Kid et football : partenariats actifs toute l'année.
- Les suggestions déterministes sont facultatives. Elles tiennent compte des horaires déjà inscrits, des participants, de la préférence de plage et des priorités. Durées par défaut indicatives (30 min tâche, 60 min mission). Aucune écriture avant validation. Pas d'appel à un modèle IA : ChatGPT peut consulter les données à la demande via les connexions autorisées.
- Vacances : https://www.education.gouv.fr/calendrier-scolaire-toutes-les-dates-des-cours-et-des-vacances-100148 ; 2027–2028 : https://www.legifrance.gouv.fr/loda/id/JORFTEXT000054457294. Mettre à jour à l'été 2028.
## Sources uniques
- Supabase `off_taches.agenda` JSON : `priority`, `duration` (minutes), `period` (morning/afternoon ou vide), `slots` objet indexé par date de l'occurrence source YYYY-MM-DD : {date,start,end}. Une occurrence déplacée conserve son identifiant `off_task_states` basé sur la date source. Les rendez-vous sont des tâches ponctuelles cat=rdv, avec horaire et participants. Ne pas dupliquer une tâche pour la déplacer.
- `off_projets.missions[].workSlots` : créneaux partagés existants ; les tâches et missions gardent leur historique. `cover_url` facultatif, HTTPS. Les projets sans photo utilisent un pictogramme.
- `off_projets` : projets, échéances, priorités et missions ; progression = étapes validées / total, pas une mesure de temps ou budget.
- Les règles de base sont aussi intégrées à `OFF_RULES` et dans le menu Règles d'organisation. Pour les modifier durablement, actualiser la configuration dans le dépôt. Ne pas stocker de données personnelles dans cette documentation.
- Autres sources autorisées : application d'exploitation (anniversaires, RH, montage), Gmail/Drive (échanges et documents), sans synchronisation permanente ni copie implicite dans OFF.
## Migration
`supabase/off_v4.sql` ajoute uniquement deux colonnes. Aucun changement de droits ou de données historiques. La V3.2 reste compatible.
