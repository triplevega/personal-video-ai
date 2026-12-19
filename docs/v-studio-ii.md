# Réalisation

Une rubrique de v studio pour le découpage, la mise en scène et le rendu des plans. Elle partage le menu et la charte « Salle de montage » avec les autres ateliers. Aucun compte Higgsfield n’est nécessaire.

## Ouvrir Réalisation

1. Extrais le ZIP dans un **nouveau dossier**. Ferme l’ancien serveur v studio sur **5173**, mais laisse ComfyUI ouvert.
2. Pour retrouver les anciennes images et vidéos, copie **le dossier `data` de ton kit précédent** dans le nouveau kit avant le premier rendu. Le kit neuf n’a qu’un dossier vide (`.gitkeep`). Ne fusionne pas deux dossiers `data` déjà utilisés. Garde l’ancien kit en sauvegarde. Tu peux aussi exécuter **Reprendre-Bibliotheque.bat** depuis le nouveau kit, tous les serveurs v studio arrêtés : indique le dossier du kit précédent. Il ne fait qu’une copie des archives et index connus, et refuse d’écraser une bibliothèque utilisée.
3. Lance **Lancer-Studio.exe** ou **Lancer-Studio.bat**, pas les deux. Ouvre **http://127.0.0.1:5173** avec le même navigateur et le même profil qu’avant. Les brouillons V1 stockés par le navigateur (LoRA, Plateau 3D, Mémo, Montage) restent liés à cette adresse. Clique sur **Réalisation** dans le menu. Le même menu reste visible ; clique sur **Images**, **Vidéo** ou n’importe quel autre atelier pour y retourner. Les films déjà créés dans le kit unifié sur le port 5173 restent accessibles dans le même navigateur.
4. Si tu as travaillé sur le kit V2 expérimental au port 5174, ses brouillons appartiennent à cette ancienne adresse et ne sont pas migrés automatiquement. Garde le dossier 5174 intact pour les retrouver. Le film de démonstration **La porte du fond** montre des illustrations, pas des rendus de ComfyUI.

## Du découpage au rendu

- **Film** : écris une direction artistique et choisis la palette. Chaque scène a une intention à part.
- **Éléments** : décris un personnage, un décor ou un accessoire. Coche « Utiliser dans ce plan » pour réutiliser sa description. Pour une référence visuelle, associe une image à l’élément puis choisis explicitement cette image dans **Images clés**. La description ne verrouille pas le visage.
- **Caméra** : définis angle, cadrage, focale, ouverture, mouvement et lumière. Ils deviennent des consignes dans le prompt visible sous le moniteur, et non des commandes physiques du modèle.
- **Images clés** : le fichier de départ est facultatif. Pour ajouter un fichier de fin, Wan + nœud ComfyUI Wan22FirstLastFrameToVideoLatent requis. Kandinsky ne prend que le départ. On ne promet pas une image finale identique au pixel près. Les illustrations ne sont pas envoyées.
- **Rendu** : choisis Wan ou Kandinsky (les modèles ComfyUI doivent déjà être installés). Commence en Rapide, 2 s. Kandinsky propose jusqu’à environ 5 s ; son désactivé par défaut. Les prises sont listées sous le plan et téléchargeables après archivage. Arrêter une prise vise seulement la tâche sélectionnée si ta version de ComfyUI l’accepte.
- **LoRA Kandinsky** : dans **Rendu**, importe un fichier compatible, choisis son intensité sur le plan, puis lance le rendu. [Pas à pas et compatibilité](kandinsky-lora.md).
- **Story-board** : réordonne les plans avec les flèches du panneau Caméra, puis clique **Lire la scène**. Le lecteur enchaîne les prises sélectionnées et tient les images fixes selon la durée du plan. Ce n’est pas un export vidéo. Télécharge les MP4 puis assemble le film dans Kdenlive ou l’atelier Montage. Le bouton **Découpage** télécharge les fiches de plans Markdown, pas les images et vidéos.

## Utiliser les créations des ateliers dans Réalisation

- **Images** : ouvre un PNG archivé, puis **Utiliser dans Réalisation**. Choisis s’il devient l’image de départ ou de fin du plan actif. Le fichier est copié dans la bibliothèque du film ; le PNG original reste intact.
- **Plateau 3D** : **Utiliser dans Réalisation** transmet la vue caméra en PNG, pas la scène 3D ni la photo d’origine.
- **LoRA** : dans l’étape Images, **Vers Réalisation** transmet la photo choisie ; ce n’est ni le modèle LoRA ni le ZIP d’entraînement.
- **Vidéo** : sur un MP4 archivé, **Utiliser dans Réalisation → Ajouter comme prise** lie le clip au plan sans dupliquer le fichier. Les coupes d’un projet Montage ne sont pas transférées ; les fichiers sources restent sélectionnables.
- Depuis **Réalisation → Créations**, parcours directement les PNG et MP4 déjà archivés. Le plan actif ne change pas avant ton choix. Remplacer une image clé existante demande confirmation.

Le passage entre les rubriques reste local. Une image n’est envoyée à Runway que si tu l’utilises comme image clé et que tu confirmes un rendu en ligne. Les projets sont sauvegardés dans le navigateur ; les clips restent dans `data/clips` de l’installation unifiée.

## Option Runway (en ligne)

Dans **Rendu → Moteur vidéo → Runway · en ligne**, colle la clé d’un projet **Runway Dev** dans la zone de mot de passe, jamais dans le chat. Le serveur v studio la garde **en mémoire seulement** : tu peux la retirer, et elle disparaît quand tu fermes le serveur. On peut aussi définir `RUNWAYML_API_SECRET` dans l’environnement de lancement.

- **Gen-4.5** : texte ou image de départ, 720p. Format carré uniquement avec une image. Prompt limité à 1 000 caractères.
- **Seedance 2.6** : 720p/1080p, texte, image de départ seule ou images de départ et de fin. Son facultatif.
- Durées proposées : 4, 5, 8 et 10 s. PNG ou JPEG de 3,3 Mo maximum par image et au moins 300 px par côté dans cette intégration. Les images du catalogue qui ne sont pas choisies dans **Images clés** ne sont pas envoyées.
- **Préparer le rendu Runway** affiche la durée, la résolution, le coût estimatif, le prompt et les noms des images. Rien n’est envoyé avant **Confirmer l’envoi payant**. En cas d’envoi non confirmé, vérifie l’historique Runway Dev avant de relancer. Ne ferme pas le studio trop tôt : le MP4 est enregistré localement au suivi de la prise, et les liens Runway expirent.
- Les crédits API sont séparés de l’abonnement Runway web. La clé, les achats de crédits et les essais réels doivent être effectués par le propriétaire du compte. Aucun téléchargement de modèle. L’arrêt d’une génération en ligne n’est pas proposé par le studio ; fermer l’onglet ne l’arrête pas. Les prises déjà archivées se lisent hors connexion.

Sources : [crédits API](https://docs.dev.runwayml.com/guides/pricing/), [paramètres](https://docs.dev.runwayml.com/assets/inputs/), [séparation de l’abonnement web](https://help.runwayml.com/hc/en-us/articles/50683115755155-Runway-API-FAQs).
