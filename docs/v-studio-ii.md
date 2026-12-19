# v studio II · Mise en scène

Une nouvelle interface de réalisation locale. Son parcours s’inspire de l’organisation caméra, décor et personnages de Cinema Studio, mais le logiciel, les rendus et les modèles sont indépendants. Aucun compte Higgsfield n'est nécessaire.

## Ouvrir la version II sans écraser ton studio actuel

1. Extrais le ZIP dans un **nouveau dossier**. Ne remplace pas l’ancien kit ou son dossier `data`.
2. Garde ton ComfyUI Desktop ouvert s’il fonctionne déjà. Lance **Lancer-Studio.exe** ou **Lancer-Studio.bat**, pas les deux. Adresse de la version II : **http://127.0.0.1:5174** ; l’ancien studio peut rester sur 5173. Laisse la fenêtre serveur ouverte.
3. Le film de démonstration **La porte du fond** montre trois plans avec des illustrations, pas des rendus de ComfyUI. Pour créer ton film, clique sur le **+** à côté du titre.

## Du découpage au rendu

- **Film** : écris une direction artistique et choisis la palette. Chaque scène a une intention à part.
- **Éléments** : décris un personnage, un décor ou un accessoire. Coche « Utiliser dans ce plan » pour réutiliser sa description. Pour une référence visuelle, associe une image à l’élément puis choisis explicitement cette image dans **Images clés**. La description ne verrouille pas le visage.
- **Caméra** : définis angle, cadrage, focale, ouverture, mouvement et lumière. Ils deviennent des consignes dans le prompt visible sous le moniteur, et non des commandes physiques du modèle.
- **Images clés** : le fichier de départ est facultatif. Pour ajouter un fichier de fin, Wan + nœud ComfyUI Wan22FirstLastFrameToVideoLatent requis. Kandinsky ne prend que le départ. On ne promet pas une image finale identique au pixel près. Les illustrations ne sont pas envoyées.
- **Rendu** : choisis Wan ou Kandinsky (les modèles ComfyUI doivent déjà être installés). Commence en Rapide, 2 s. Kandinsky propose jusqu’à environ 5 s ; son désactivé par défaut. Les prises sont listées sous le plan et téléchargeables après archivage. Arrêter une prise vise seulement la tâche sélectionnée si ta version de ComfyUI l’accepte.
- **Story-board** : réordonne les plans avec les flèches du panneau Caméra, puis clique **Lire la scène**. Le lecteur enchaîne les prises sélectionnées et tient les images fixes selon la durée du plan. Ce n’est pas un export vidéo. Télécharge les MP4 puis assemble le film dans Kdenlive ou l’atelier Montage. Le bouton **Découpage** télécharge les fiches de plans Markdown, pas les images et vidéos.

## Les ateliers et les données

**Ateliers** ouvre les rubriques Vidéo, Images, Plateau 3D, Montage, LoRA et Mémo sur la même installation II. Elles restent séparées du nouveau découpage ; le transfert d’une image se fait pour l’instant par PNG. Les projets sont sauvegardés dans ce navigateur et à cette adresse. Les MP4 sont dans `data/clips` de la version II. Les données de la version I ne sont pas migrées automatiquement. Garde l’ancien dossier et évite d'effacer les données du navigateur si tu veux retrouver tes brouillons.

MiniMax reste dans l’atelier Vidéo historique et reste facultatif, en ligne. Aucun API Higgsfield, modèle propriétaire, système d’acteurs ou outil de collaboration d’Higgsfield n’est inclus.
