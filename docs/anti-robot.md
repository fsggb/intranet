# Contrôle anti-robot (Cloudflare Turnstile)

Protège l'envoi des codes de connexion par e-mail et l'ouverture d'une conversation dans l'Aide. Tant que les clés manquent, le contrôle est inactif
et rien ne change pour personne.

1. Cloudflare > Turnstile > Add widget : nom « Intranet FSGGB », domaines `intranet.fsggb.workers.dev` et `fsggb.github.io`, mode **Managed**.
2. Clé publique (Site Key) : la mettre dans `config.js`, `window.SCOUTHUB_TURNSTILE`, et publier. **Avant l'étape 3**, sinon plus personne ne reçoit de code.
3. Clé secrète (Secret Key) : secret `TURNSTILE_SECRET` sur les Workers `auth` ET `scouthub` (Settings > Variables and Secrets).

Pour l'arrêter : supprimer le secret `TURNSTILE_SECRET` des deux Workers.
