# Une image de départ et une image de fin

Dans **Vidéo**, ajoute l’image de départ ; le champ **Image de fin** apparaît
sur les moteurs compatibles. Utilise deux images avec le même cadrage pour
limiter les recadrages et décris le mouvement qui relie ces images.
L’image de fin est une référence de génération, pas une image collée après coup.

## Wan 2.2 5B, hors ligne

Le moteur reste le même. Seul le mode à deux images nécessite l’extension
[Wan22FirstLastFrameToVideoLatent](https://github.com/stduhpf/ComfyUI--Wan22FirstLastFrameToVideoLatent).
Le studio ne l’installe pas automatiquement et n’inclut pas son code.

1. Installe l’extension dans le dossier `custom_nodes` du ComfyUI que tu utilises,
   puis redémarre ComfyUI. Dans le doute, récupère le chemin **ComfyUI Path** du
   journal de démarrage ; `custom_nodes` se trouve sous ce dossier, pas dans
   le dossier partagé des modèles. Aucun nouveau poids n’est nécessaire.
2. Choisis **Wan 2.2 5B · local**, ajoute les deux images et commence par
   **Rapide**, environ 2 secondes.
3. Sans image de fin, Wan conserve le workflow natif, sans extension.

## MiniMax H3 et H3 Lite, en ligne

Ajoute la première image et éventuellement l’image de fin dans le panneau
MiniMax. Les deux fichiers sont nommés sur l’écran de confirmation ; ils ne
sont transmis au fournisseur qu’une fois l’envoi payant confirmé. Ce mode utilise
les rôles `first_frame` et `last_frame` documentés par
[MiniMax](https://platform.minimax.io/docs/api-reference/video-generation-v2-create).

La version **Kandinsky T8** intégrée au studio ne prend pas l’image de fin en charge.
