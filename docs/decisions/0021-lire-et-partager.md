# 0021 — Lire un livre, passer à une autre appli

- Statut : adoptée
- Date : 2026-12-22

## Décisions

- **Lecteur EPUB intégré** (epub.js, BSD), chargé à la demande, hors ligne. La page atteinte est gardée sur l'objet, donc la même sur tous les appareils. Les scripts d'un livre ne s'exécutent jamais.
- **Ou dans une autre appli** : le fichier se donne par le menu de partage du téléphone, là où le navigateur le permet ; sinon il se télécharge.
- **Mihon et ses variantes** (dont Mihon Upscale) n'offrent pas d'adresse à ouvrir depuis un site, mais acceptent un texte partagé et le cherchent dans leurs sources : « Chercher dans Mihon » partage le titre.
- **Alvéa dans le menu Partager** (`share_target`) : une vidéo ou une page partagée depuis le téléphone ouvre la fenêtre d'ajout, prête à confirmer. Sur ordinateur, coller une adresse n'importe où fait de même.
