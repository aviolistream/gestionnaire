# Gestionnaire AvioliStream

Interface de gestion des commandes, comptes et profils AvioliStream.
Site 100% statique — se connecte directement à Supabase depuis le navigateur.
Aucune fonction serveur ici (les Edge Functions restent sur Supabase, pas touchées).

## Déployer sur GitHub Pages

1. Va sur https://github.com/new et crée un nouveau dépôt (ex: `aviolistream-gestionnaire`).
   - Public ou privé, peu importe pour GitHub Pages (privé fonctionne aussi, juste pas sur le plan gratuit
     avant 2021 — aujourd'hui Pages marche même sur repo privé avec un compte gratuit).
2. Une fois le dépôt créé, clique sur "uploading an existing file" (ou "Add file" → "Upload files").
3. Glisse le fichier `index.html` de ce dossier.
4. Commit directement sur la branche `main`.
5. Va dans **Settings** (du dépôt) → **Pages** (menu de gauche).
6. Sous "Build and deployment" → Source : choisis **Deploy from a branch**.
7. Branch : `main`, dossier : `/ (root)` → **Save**.
8. Attends 1-2 minutes. L'adresse sera affichée en haut de cette même page Pages,
   du type : `https://<ton-pseudo-github>.github.io/<nom-du-depot>/`

## Après le déploiement

- Vérifie que le gestionnaire se connecte bien à Supabase (les identifiants sont déjà dans le fichier,
  rien à configurer).
- Si tu veux un domaine personnalisé, tu peux l'ajouter dans Settings → Pages → Custom domain.
- Pour toute future mise à jour : remplace `index.html` via "Add file" → "Upload files" sur la même page,
  ou "Edit" directement dans l'interface GitHub — le site se republie automatiquement en ~1 minute.
