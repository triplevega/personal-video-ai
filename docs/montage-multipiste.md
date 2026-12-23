# Montage multipiste · v studio

La rubrique Montage conserve chaque séquence historique et les montages associés aux films de Réalisation. Elle ne modifie ni les rendus originaux ni les projets existants.

## Première séance
1. Termine les rendus WanGP. Ouvre Montage ; choisis le film ou Montage historique.
2. **Importer MP4 depuis WanGP** : sélectionne les clips (multi-sélection) dans leur dossier de sortie. Le studio copie les fichiers dans ses archives locales et ajoute les clips à la fin de la séquence. Les MP4 déjà rendus depuis v studio se trouvent aussi dans Plans disponibles.
3. Dans Piste vidéo, clique un plan pour le couper, le scinder au curseur, le déplacer ou le retirer. Dans Montage multipiste, glisse un plan sur un autre pour changer l'ordre.
4. Sélectionne un plan et choisis sa transition **à l'entrée** : coupe franche, fondu enchaîné, fondu au noir, fondu au blanc, volet horizontal. Une transition chevauche les deux plans ; sa durée est limitée à la moitié de chacun. La durée réelle est indiquée. Règle le niveau du son original de chaque plan (0 % = muet).
5. Choisis Voix, Musique ou Ambiance et importe tes fichiers WAV, MP3, OGG ou M4A. Tu peux avoir plusieurs fichiers par piste. Clique ou glisse le bloc audio, règle précisément sa position, ses points d'entrée et de sortie, son niveau et ses fondus. Le bouton Retirer de la piste ne supprime pas le fichier source. La ligne de temps supérieure du montage multipiste permet de positionner le curseur d'import.
6. **Calculer le montage MP4** produit un aperçu fidèle avec transitions et mixage, à 480p (test), 720p ou 1080p. Le lecteur du haut joue les coupes seules et sert au dérushage ; la lecture exacte se fait dans le lecteur sous le bouton de calcul. Clique Télécharger le montage pour obtenir le MP4 final. Après toute modification, recalcule avant d'exporter ; l'ancien rendu reste disponible et identifié comme précédent.

Le rendu est local CPU, sans modèle vidéo ni crédit. Laisse v studio ouvert pendant le calcul. La résolution est ajustée au format du premier clip (paysage, portrait ou carré) ; les autres sont inscrits sans déformation. Le MP4 contient une piste vidéo H.264 et une piste audio AAC mixée. Le montage multipiste ne tente pas de reproduire tout After Effects (pas encore de compositing de calques vidéo, masques, keyframes ou effets avancés).

## FFmpeg sous Windows
FFmpeg et FFprobe sont nécessaires pour importer/sonder les fichiers et rendre le montage. Si le studio les détecte déjà, rien à installer. Sinon, récupère une distribution Windows depuis https://ffmpeg.org/download.html#build-windows et place les deux exécutables dans `v studio\tools\ffmpeg\bin` ou rends-les disponibles dans PATH. Redémarre le studio puis clique **Vérifier à nouveau**. Les binaires ne sont pas inclus dans le kit.

## Conservation
Les paramètres de la séquence et des pistes sont automatiquement sauvegardés dans le navigateur ou la version autonome (même profil). Sauvegarde le dossier `data` : les MP4 importés se trouvent dans `data/clips`, les sons copiés et rendus assemblés dans `data/montage-pro`. Aucune suppression automatique des sources : les copies occupent de la place sur le disque. Les réglages de pistes sont inclus dans le transfert .vstudio. Limites actuelles : 40 plans, 5 minutes avant chevauchements, 24 éléments audio, 512 Mio par MP4, 128 Mio par audio. Les sources audio peuvent dépasser la durée du montage ; la partie au-delà de la fin n'est pas exportée.

L'export Kdenlive historique reste disponible dans la section repliée. Il transmet uniquement les coupes de base, pas les transitions et pistes audio de ce nouvel éditeur.
