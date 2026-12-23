# Page Aide : messagerie du service informatique (cahier des charges)

Demande de l'administrateur (10/12/2026). Chantier à part, à mener dans sa propre session.

## But
Une page **Aide très complète** + une **messagerie** pour contacter le service informatique. Les messages reçoivent d'abord la réponse
de l'assistant (ChatGDB, mode dépannage). Un humain prend le relais quand il le faut.

## Principes
- **IA de dépannage, pas de conversation libre** : elle ne répond que sur l'usage des outils de la fédération (fiches de connaissances
  de ChatGDB), refuse poliment le reste. Cela évite l'abus de l'IA.
- **Style humain, sobre, sans « jargon IA »** ; signature **Claude G.** ; formule finale **« FSS »** (Fraternel salut scout), sans explication.
- **Honnêteté** : le ton est humain, mais l'assistant ne ment jamais sur sa nature. À la question sincère « êtes-vous une IA ? », il répond
  vrai (« assistant du service informatique, appuyé par l'équipe »). La page Aide indique en une ligne que l'assistant est une IA
  encadrée par le service informatique. Pas d'affirmation « je suis humain ».
- **Escalade rare** : seulement si la fiche de connaissances ne permet vraiment pas de répondre. L'assistant dit alors qu'il demande
  l'avis d'un collègue ; un **dossier complet** est envoyé par mail au service informatique : doléances, étapes déjà essayées, captures
  d'écran, identité et contexte de l'utilisateur (compte, rôle, navigateur, page, outil concerné), historique du fil.
- **Plusieurs administrateurs** se connectent à la messagerie pour répondre eux-mêmes ; quand un humain écrit, l'IA se tait (elle doit
  savoir quand répondre et quand ne pas répondre).
- **Équipe visible** : tous les membres du service informatique apparaissent ; l'utilisateur peut **choisir son interlocuteur**.
  Ceux qui ne sont pas disponibles : l'assistant répond au nom de l'équipe ou transmet.
- **Interface calquée sur WhatsApp** : liste de conversations, bulles, horaires, accusés de lecture, envoi de photos / captures d'écran.
- Option envisagée : notification à l'administrateur par messagerie (WhatsApp ou autre) pour répondre depuis le téléphone.

## Contraintes techniques
- Cloudflare gratuit seulement (Workers, D1, Durable Objects si utile, Cache API ; ni KV ni R2). Captures : à stocker sur le Drive
  (compte de service) ou réduites en D1.
- Connexion unifiée (`sso.js`) ; données personnelles minimales, accès limité aux administrateurs ; durée de conservation à fixer ; mention
  d'information RGPD sur la page.
- Réponses IA : Worker `scouthub` (route /chat de ChatGDB), connaissances dans le dépôt ChatGDB (`connaissances/src/**.md`) ; prévoir des
  fiches « dépannage » dédiées.
- Limite de débit généreuse par personne ; Turnstile (gratuit) contre les robots.
- Mail au service informatique : via l'API de messagerie prévue pour le compte de service (voir architecture-cible.md).
- Les tests ne créent que des comptes `test-*@fsggb.fr`, supprimés ensuite.

## À livrer par étapes
1. Page Aide statique complète (parcours, FAQ générée depuis les fiches).
2. Messagerie : D1 (conversations, messages, membres), API Worker, interface WhatsApp-like.
3. Assistant de dépannage (prompt, règles de refus, signature, escalade).
4. Dossier d'escalade par mail + interface des administrateurs (réponse, prise en main, choix de l'interlocuteur).
5. Notifications, limites, Turnstile, revue de sécurité.

## État au 23/12/2026 (révision de la plateforme)
| Exigence | État |
|---|---|
| Page Aide complète (parcours, questions fréquentes) | `guide.html`, lisible aussi sans connexion. Questions écrites à la main, pas encore générées depuis les fiches |
| Mention « l'assistant est une IA encadrée » | **retirée à la demande de l'administrateur** (décision confirmée le 23/12/2026) : Claude G. ne le dit que si on le lui demande, et répond alors vrai. Ne pas la remettre |
| Mention d'information RGPD | `guide.html#donnees` |
| Durée de conservation | 12 mois, effacement automatique chaque nuit (`purgerAide`) |
| Accusés de lecture | « Envoyé » puis « Lu » sous le dernier message (`aide_fils.lu_membre`, `lu_equipe`) |
| Dossier d'escalade complet | ajout du profil, du navigateur, de l'écran, de la page d'origine et du nombre de captures |
| Choix de l'interlocuteur | retiré volontairement le 12/12/2026 : l'assistant répond d'abord |
| Limite de débit | 40 messages par heure |
| Turnstile | code en place ; actif dès que les clés sont posées (`docs/anti-robot.md`) |
| Notification sur téléphone | mail seulement |
