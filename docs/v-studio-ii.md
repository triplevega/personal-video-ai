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

## Option Runway (en ligne)

Dans **Rendu → Moteur vidéo → Runway · en ligne**, colle la clé d’un projet **Runway Dev** dans la zone de mot de passe, jamais dans le chat. Le serveur v studio la garde **en mémoire seulement** : tu peux la retirer, et elle disparaît quand tu fermes le serveur. On peut aussi définir `RUNWAYML_API_SECRET` dans l’environnement de lancement.

- **Gen-4.5** : texte ou image de départ, 720p. Format carré uniquement avec une image. Prompt limité à 1 000 caractères.
- **Seedance 2.6** : 720p/1080p, texte, image de départ seule ou images de départ et de fin. Son facultatif.
- Durées proposées : 4, 5, 8 et 10 s. PNG ou JPEG de 3,3 Mo maximum par image et au moins 300 px par côté dans cette intégration. Les images du catalogue qui ne sont pas choisies dans **Images clés** ne sont pas envoyées.
- **Préparer le rendu Runway** affiche la durée, la résolution, le coût estimatif, le prompt et les noms des images. Rien n’est envoyé avant **Confirmer l’envoi payant**. En cas d’envoi non confirmé, vérifie l’historique Runway Dev avant de relancer. Ne ferme pas le studio trop tôt : le MP4 est enregistré localement au suivi de la prise, et les liens Runway expirent.
- Les crédits API sont séparés de l’abonnement Runway web. La clé, les achats de crédits et les essais réels doivent être effectués par le propriétaire du compte. Aucun téléchargement de modèle. L’arrêt d’une génération en ligne n’est pas proposé par le studio ; fermer l’onglet ne l’arrête pas. Les prises déjà archivées se lisent hors connexion.

Sources : [crédits API](https://docs.dev.runwayml.com/guides/pricing/), [paramètres](https://docs.dev.runwayml.com/assets/inputs/), [séparation de l’abonnement web](https://help.runwayml.com/hc/en-us/articles/50683115755155-Runway-API-FAQs).
