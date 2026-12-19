# v studio

[Mode d’emploi de la rubrique Réalisation](docs/v-studio-ii.md). Le découpage réutilise les images et MP4 des ateliers depuis le même menu.

Atelier vidéo local, anciennement Personal Video AI : API FastAPI, interface React et adaptateur ComfyUI. Le workflow API `workflows/video_api.json` correspond au modèle local Wan 2.2 TI2V 5B, réglé sur 640 × 352 et 49 images. Les poids du modèle doivent être installés séparément dans ComfyUI.

L’intro v studio dure environ 1,4 seconde au premier affichage de l’onglet. Elle se passe avec **Passer l’intro** ou **Échap**, et n’apparaît pas si le navigateur demande un mouvement réduit. Le cache du navigateur, les drafts et les archives ne changent pas de format. Les logos vectoriels sont dans `frontend/public/` : `studio.svg` (icône) et `v-studio-logo.svg` (version avec le nom).

[Charte graphique « Salle de montage »](docs/charte-graphique.md) : couleurs du logo, typographie locale et règles des composants de l’interface.

## Lancer sous Windows

Avec le kit Windows x64, extrayez tout le ZIP et gardez `Lancer-Studio.exe`, `Lancer-Studio.bat`, `runtime/` et les autres dossiers ensemble. Le kit inclut l’interface compilée et Python avec les dépendances du studio : inutile d’installer Python ou Node.js séparément pour ce kit. ComfyUI Portable NVIDIA et les poids Wan ne sont pas inclus. Placez `ComfyUI_windows_portable` à côté du dossier du studio, ou indiquez son chemin au premier lancement. Si ComfyUI tourne déjà sur l’adresse locale configurée, le lanceur le réutilise.

Double-cliquez sur **`Lancer-Studio.exe` ou `Lancer-Studio.bat`**, pas sur les deux. Le lanceur part du même dossier, démarre le moteur local si nécessaire, puis ouvre l’atelier sur `http://127.0.0.1:5173`. Si ComfyUI est absent, l’atelier peut s’ouvrir pour préparer un LoRA ou lire les MP4 déjà archivés. Laissez les fenêtres ComfyUI et Personal Video AI ouvertes pendant que vous travaillez.

**Copie du code source depuis GitHub, sans le kit :** installez Python 3.11+ et Node.js LTS, lancez `Preparer-Studio.bat` une première fois avec Internet, puis `Lancer-Studio.bat`. La préparation crée l’environnement et construit l’interface. Les lancements suivants ne téléchargent rien.

## Prérequis

- Python 3.11 ou plus récent
- Node.js 20 ou plus récent avec npm
- ComfyUI pour soumettre de vraies générations

## Démarrer l'API

Depuis `backend` :

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

Ouvrir http://127.0.0.1:8000/api/health ou http://127.0.0.1:8000/docs.

## Démarrer l'interface

Depuis `frontend` :

```powershell
npm.cmd install
npm.cmd run dev
```

Ouvrir http://127.0.0.1:5173. Vite transmet `/api` à l'API locale. L'utilisation de `npm.cmd` évite le blocage éventuel de `npm.ps1` par PowerShell.

L’atelier React réunit les réglages de création, le moniteur de lecture et la bibliothèque des plans. La recherche filtre les descriptions déjà chargées ; `Ctrl+Entrée` (ou `Cmd+Entrée`) lance le rendu quand le curseur est dans la description. L’interface ne charge ni police, ni icône, ni service externe.

## Carnet de production

L’onglet **Mémo** réunit sept listes à cocher, de la préparation hors ligne jusqu’au rendu final dans Kdenlive. Crée un carnet par film, ajoute des notes à chaque étape et utilise **Reprendre** pour ouvrir la première étape incomplète. Le LoRA peut être passé sans compter dans la progression. Les titres, notes et cases sont conservés dans le même navigateur et à la même adresse locale. Ils ne sont pas inclus dans le dossier `data/` et peuvent disparaître si tu effaces les données de navigation du studio. Le mémo n’envoie rien à ComfyUI.

## Dessin vers références réalistes

Dans **LoRA → Personnage → Depuis un dessin**, importe ton dessin PNG/JPEG/WebP (exporte d’abord un PNG depuis le fichier de travail Krita ou Photoshop), et éventuellement une image de palette ou de détail. Décris les éléments à conserver, en particulier le côté anatomique des détails asymétriques. Trois propositions en lumière neutre sont calculées l’une après l’autre ; le moteur explore la finition, pas trois personnages différents.

Valide une **référence maître**. Génère ensuite Face, Trois-quarts, Profil gauche, Profil droit, Dos et En pied au choix. Pour un angle, les références sont toujours le dessin + l’image maître, puis éventuellement le croquis propre à cet angle (ou la référence secondaire si le croquis n’existe pas). Un dos non dessiné reste une interprétation, à vérifier. Relancer un angle n’efface pas la version validée. Ouvre l’image en grand et vérifie le visage, les proportions, les motifs et le sens des détails. Varie la lumière et le fond sur quelques vues, sans mélanger de personnages.

Valide les bonnes vues, puis coche celles à **Ajouter au LoRA**. Les légendes proposées décrivent l’angle et la lumière ; corrige-les avant d’exporter le kit d’entraînement Wan. L’original ne rejoint pas automatiquement le jeu d’images. L’atelier empêche le mélange avec un autre jeu déjà chargé. Les rendus intermédiaires sont sauvegardés dans ComfyUI (`output/v-studio-design/`), les références envoyées dans `input/v-studio-design/`, et le brouillon de travail dans le navigateur. **Nouveau dessin** remet le brouillon de l’atelier à zéro, sans supprimer les fichiers du moteur ou les références déjà ajoutées au LoRA.

Ce parcours réutilise **FLUX.2 Klein 4B FP8** du Casting réaliste, sans modèle supplémentaire si le casting fonctionne déjà. Le calcul reste dans ComfyUI local. Trois références simultanées demandent plus de mémoire qu’un portrait seul : si nécessaire, commence sans vue ou palette supplémentaire. L’entraînement du LoRA reste externe à v studio.

## Passerelles locales : Blender, Kdenlive et FFmpeg

Ces outils gratuits et open source sont **facultatifs et installés séparément**. Le ZIP de v studio ne les télécharge ni ne les inclut. ComfyUI n’est pas nécessaire pour ces passerelles si les plans vidéo sont déjà archivés.

- **[Blender](https://www.blender.org/download/)** : installe Blender normalement, puis ouvre **Plateau 3D → Relais Blender**. **Ouvrir le plan dans Blender** construit une scène éditable, en garde une copie dans `data/blender/` et lance Blender localement. **Télécharger le .blend** évite le lancement. Le décor modulaire, les blocs, la caméra, le sol et des lumières réelles sont transférés. Lumières et matériaux sont approximatifs ; la brume est conservée comme note de scène mais n’est pas rendue automatiquement. Le lanceur cherche Blender dans le PATH et dans le dossier d’installation standard sous Windows ; pour une installation portable, donne le chemin absolu de `blender.exe` dans la variable d’environnement `PVA_BLENDER` et relance le studio.
- **[Kdenlive](https://kdenlive.org/download/)** : utilise une version 25.04 ou plus récente qui propose [l’import OpenTimelineIO](https://docs.kdenlive.org/en/user_interface/menu/file_menu.html). Dans **Montage → Sorties du montage → Exporter vers Kdenlive**, télécharge et extrais le ZIP entier. Dans Kdenlive, utilise **Fichier → Importer un projet OpenTimelineIO**, puis sélectionne `V-Studio.otio`. Garde `media/` à côté ; si nécessaire, réassocie les clips à ce dossier. Le ZIP transfère l’ordre et les coupes à 24 i/s d’une piste vidéo, pas les titres, transitions ou la piste d’ambiance de l’aperçu. Un fichier `coupes.csv` permet de refaire le montage si le menu OTIO est absent. Aucun logiciel n’est requis pour fabriquer ce ZIP.
- **[FFmpeg pour Windows](https://ffmpeg.org/download.html#build-windows)** : prends un paquet qui contient `ffmpeg.exe` et `ffprobe.exe`, avec libx264 et AAC. Place-les ensemble dans `tools/ffmpeg/bin/` à côté du lanceur (ou ajoute-les au PATH). Tu peux aussi définir les chemins absolus via `VSTUDIO_FFMPEG` et `VSTUDIO_FFPROBE`. Dans **Montage → Sorties du montage**, importe si besoin une ambiance WAV, MP3, OGG ou M4A (32 Mo maximum), ajuste son niveau, puis clique sur **Exporter l’aperçu MP4**. Il mélange la piste d’ambiance depuis le début et garde le son des clips sauf si tu le coupes. L’export brouillon est limité à 60 extraits et 5 minutes, à 24 i/s, dans l’orientation du premier plan.

## Atelier images

Ouvre **Images** pour créer un décor, un accessoire, un portrait ou une image de départ. Essaie un exemple (si le champ est vide), ou décris simplement le sujet, le cadrage et la lumière. Une référence PNG/JPEG/WebP reste facultative ; le **Plateau 3D → Utiliser dans Images** joint directement le cadrage et son éclairage. Choisis une direction visuelle, le format et le profil **Essai** pour commencer. **Détaillée** augmente la taille du PNG, pas le nombre d’étapes de calcul.
Dans **Images → Direction visuelle**, les 20 styles sont répartis en quatre
familles : cinéma, photographie, préproduction et design, illustration et matière.
Les styles ajoutent une direction au texte envoyé à FLUX.2 Klein, sans installer
d’autres modèles. Utilise la même graine et le même texte pour comparer deux styles.


L’atelier utilise les mêmes fichiers FLUX.2 Klein 4B que le Casting réaliste et envoie les entrées uniquement à ComfyUI local. Au premier affichage réussi, le PNG est copié dans `data/stills/` avec son historique dans `data/stills.sqlite3`. Un PNG archivé se lit même si ComfyUI est fermé. Si tu as laissé un rendu en file, rouvre-le dans la bibliothèque pour récupérer le PNG tant que son historique est disponible dans ComfyUI.

**Repartir de cette image** la réutilise comme référence dans Images. **Utiliser dans Vidéo** l’ajoute à Wan 2.2 comme image de départ, sans lancer la vidéo. **Reprendre les réglages** recopie la description, le format, la direction et la graine, mais pas la référence d’origine. Pour conserver la bibliothèque lors d’une mise à jour, copie le dossier `data` avec le studio fermé.

## Concevoir un plan en 3D

Dans **Plateau 3D**, pars du plan d’exemple, place les personnages, les blocs et les murs, puis compare la **Vue du dessus** et la **Vue caméra**. Glisse les repères sur le plan, ou utilise les curseurs accessibles au clavier. Les préréglages **Plan large / Plan moyen / Gros plan** cadrent le personnage sélectionné, ou le premier personnage du plateau. Les curseurs permettent ensuite d’ajuster hauteur, cible et angle de champ.

**Dupliquer le plan** conserve le décor pour tester un autre cadrage. Les plans sont sauvegardés dans le même navigateur à la même adresse locale. Ce petit moteur de prévisualisation dessine des volumes simples en perspective avec Canvas : il ne demande ni modèle, ni connexion, ni dépendance 3D à installer. Il ne propose pas de rendu photoréaliste, d’animation ou d’import de modèles.

Dans **Architecture**, choisis Bureau vitré, Couloir technique ou Hall brutaliste. La confirmation remplace seulement le décor et le sol du plan, jamais ses personnages, sa caméra ou sa lumière. Duplique d’abord le plan si tu veux garder les deux décors. Les murs, fenêtres, passages, piliers, tables et blocs se positionnent et se redimensionnent individuellement ; choisis par exemple du béton, de l’acier ou du bois pour un objet et une autre matière pour le sol.

Dans **Ambiance lumineuse**, essaie Studio neutre, Fenêtre ambrée, Bureau froid ou Alerte rouge. Déplace la source principale (losange violet sur la vue du dessus) ou règle sa position et sa hauteur au clavier avec les curseurs. Ajuste ensuite la couleur et l’intensité de la source, la lumière ambiante et la brume. Le moteur dessine des ombres de sol et des matières simplifiées, pas de verre réfractant ou d’éclairage physiquement simulé.

### Décor par blocs

Dans la **Vue du dessus → Construction**, choisis une matière et pose des blocs d’un mètre en cliquant ou en glissant sur la grille. Change de niveau pour empiler, bâtir un étage ou poser un toit. **Rectangle** remplit une surface entre deux coins ; **Mur vertical** trace une paroi entre deux points à la hauteur choisie (la grille a six niveaux). **Effacer** agit seulement sur le niveau courant, et la **Pipette** reprend la matière d’un bloc. Le dernier geste peut être annulé ou rétabli pendant la session. Si tu préfères le clavier, vise une case avec les flèches et applique l’outil avec Entrée, ou ouvre **Clavier et placement précis**.

Le décor par blocs se sauvegarde avec le plan et se copie en le dupliquant. **Terrain dégagé** enlève les éléments modulaires après confirmation, sans effacer les blocs ni les personnages. Utilise **Placement** et le réglage de hauteur de l’objet pour mettre un personnage ou un meuble sur une plateforme. Limite de 900 blocs par plan, dans une grille de 15 × 15 cases et 6 niveaux. Ce mode est un outil de maquette : il ne lit ni ne crée de monde Minecraft.

**Télécharger le PNG** enregistre uniquement le cadrage (sans grille). **Utiliser dans Vidéo** l’ajoute comme image de départ au formulaire Wan et détecte son format. Il ne part aucun rendu sans clic sur **Générer le plan**. Conserve des PNG comme références si tu veux retrouver les cadrages sur un autre ordinateur.

## Premier plan guidé avec Wan 2.2 5B

Dans **Vidéo → Création guidée · Wan 2.2 5B → Ouvrir le tuto**, choisis le texte seul ou un dessin de départ. Le guide explique comment utiliser le profil **Rapide** pour un plan d’environ deux secondes, puis comment écrire une action simple et récupérer le MP4. Tu peux conserver ta propre description ou remplacer explicitement le texte par l’exemple de Nori. Le rendu ne part que quand tu cliques sur **Générer le plan du tuto**.

Wan 2.2 TI2V 5B reste le moteur du studio. Le parcours réutilise ComfyUI et les poids existants : aucun nouveau téléchargement, compte en ligne ou moteur cloud.

## Brancher ComfyUI

1. Démarrer l'instance locale ComfyUI. Le modèle Wan 2.2 TI2V 5B, son VAE et son encodeur texte doivent être présents dans ComfyUI.
2. Copier `config/settings.example.json` vers `config/settings.json`. L'URL par défaut est `http://127.0.0.1:8188` et le nœud de prompt du workflow fourni est `6`.
3. Envoyer `POST /api/generate` avec `{"prompt":"Une scène de forêt au lever du soleil"}`. La réponse contient l'identifiant de tâche ComfyUI. `GET /api/jobs/{id}` expose son état et l'URL vidéo après la génération ; l'interface affiche automatiquement le résultat.

Sans configuration, `/api/generate` répond 503 avec une explication. Avec la configuration mais sans instance ComfyUI active, il répond 502. Le workflow fourni dépend des modèles Wan 2.2 installés localement.

## Historique

Chaque génération envoyée depuis l'interface est enregistrée dans `data/jobs.sqlite3`. La section **Mes créations** permet de rouvrir les rendus après avoir fermé le navigateur. `GET /api/jobs` fournit les entrées récentes. À la première ouverture d’un rendu terminé (y compris depuis l’historique), l'application sauvegarde le MP4 dans `data/clips/<id>.mp4`. Une fois « Copie locale prête pour le montage » affiché, on peut fermer ComfyUI et continuer à lire ou télécharger le plan depuis l’interface. On peut aussi importer le MP4 de `data/clips` directement dans Kdenlive, même si l’application est fermée.

Les anciens rendus sont copiés à la demande : ouvrez-les une fois avec ComfyUI en marche et leur sortie encore disponible. Conservez `data/clips` et `data/jobs.sqlite3` pour garder les plans et l’historique. La copie utilise de la place supplémentaire ; aucun fichier de sortie ComfyUI n’est supprimé.

Pour vérifier le fonctionnement hors connexion, coupez le réseau, lancez ComfyUI et l’application déjà installés, puis générez un plan court. Attendez la copie locale, fermez ComfyUI et rouvrez le plan dans « Mes créations ». La génération d’un nouveau plan nécessite toujours ComfyUI.

L'interface propose les formats paysage, carré et portrait, ainsi que des durées d'environ 2 ou 3 secondes selon le mode de qualité. Ces choix règlent le nœud vidéo du workflow Wan 2.2 avant l'envoi à ComfyUI. Le nombre d'images est respectivement 49 ou 73 à 24 images par seconde ; la durée exacte du fichier peut varier légèrement.
Le mode **Détaillé** utilise 832 × 480 en paysage, 640 × 640 en carré ou 480 × 832 en portrait, sur environ 2 secondes. Le mode **Rapide** conserve les résolutions précédentes et permet environ 2 ou 3 secondes. Le mode Détaillée a été vérifié en portrait sur une RTX 5070 Ti Laptop 12 Go ; les autres combinaisons dépendent de la mémoire disponible.

### Qualité maximale

Dans **Qualité**, choisissez **Qualité maximale** pour générer nativement en **1280 × 704** (paysage) ou **704 × 1280** (portrait), les dimensions 720p du [modèle Wan 2.2 TI2V 5B](https://github.com/Wan-Video/Wan2.2#run-text-image-to-video-generation). Le mode carré **928 × 928** est expérimental. Les plans sont limités à **49 images à 24 i/s** (environ deux secondes). Le nombre d’étapes est réglable à **30, 40 ou 50** (par défaut, le [réglage de référence Wan](https://github.com/Wan-Video/Wan2.2/blob/main/wan/configs/wan_ti2v_5B.py)). Ces options n’installent aucun modèle ni service supplémentaire.

Ce mode n’est pas garanti sur 12 Go de mémoire vidéo. Essayez d’abord un plan court ; si ComfyUI manque de mémoire, revenez en **Détaillée** ou **Rapide**. Réduire les étapes réduit surtout le temps de calcul. Pour un workflow personnalisé, `sampler_node_id` peut être réglé dans `config/settings.json` si le nœud qui contient `steps` diffère du nœud déjà configuré dans `seed_node_id`.

Une image de départ PNG, JPEG ou WebP (10 Mo maximum) peut être choisie avant la génération. Elle est envoyée à l'instance locale ComfyUI et branchée sur l'entrée `start_image` du workflow Wan 2.2. Sans image, le mode texte vers vidéo reste disponible.

## Prévisualiser un montage

Dans **Montage**, clique sur **Ajouter** pour placer les plans archivés sur la piste, dans l’ordre souhaité. Sélectionne un plan pour ajuster ses points **Début** et **Fin** (en secondes dans le clip), le déplacer ou le retirer. Le bouton **Lecture** enchaîne les portions choisies. La barre de position permet d’aller directement à un endroit de la séquence.

Ce montage est un aperçu local : les MP4 sources ne sont ni modifiés, ni copiés, ni réencodés. Les réglages de la piste restent dans le navigateur. Les plans doivent être sauvegardés dans l’archive locale (statut **MP4 sauvegardé**) avant de pouvoir être ajoutés ; ComfyUI n’a pas à rester ouvert pour le montage. Pour partager un brouillon MP4 ou transférer les coupes vers Kdenlive, utilise **Sorties du montage**.

## Créer un LoRA (Wan 2.2 TI2V 5B)

Dans l’onglet **LoRA**, choisis le modèle **Personnage** ou **Style**, nomme le projet et choisis un mot déclencheur. Ajoute au moins trois images de référence, puis renseigne une légende par image. Trois images permettent de préparer un essai d’entraînement ; pour un vrai projet, diversifie et étoffe ton jeu d’images. L’assistant ajoute automatiquement le mot déclencheur aux légendes lors de l’export.

Sous **LoRA → Personnage → Casting d’après un scénario**, colle un synopsis ou essaie l’exemple avec Mara. L’atelier propose trois pistes de rôles à partir de thèmes repérés dans le texte et de références cinématographiques. Chaque fiche contient une direction de jeu, un essai caméra et une silhouette modifiable. Tu peux lier une fiche au brouillon LoRA, la télécharger ou préparer un portrait dans Images, sans lancer de rendu. [Guide du casting par scénario](docs/casting-scenario.md).

La suggestion de casting est préparée dans le navigateur, sans GPU et sans réseau. Ce sont des pistes de conception, pas un rendu ni un jeu d’entraînement. Dessine ou génère des références séparées avant de les importer.

L’export ZIP réunit les images, les légendes, une configuration `training.json` pour [AI Toolkit et Wan 2.2 5B](https://ostris.com/docs/ai-toolkit/models/wan22-5b), et un mode d’emploi. Les références ne sont envoyées à aucun serveur. Le brouillon (un à la fois) est conservé dans ce navigateur. Télécharge le kit avant de remplacer le brouillon par un nouveau projet.

Décompresse le kit dans le dossier AI Toolkit contenant `run.py`, active son environnement Python et suis la commande indiquée. La préparation du kit marche hors ligne ; l’entraînement se fait dans AI Toolkit, pas dans le navigateur. Les poids et dépendances peuvent nécessiter un premier chargement en ligne ; vérifie qu’une étape complète passe avant de couper Internet. Le profil Essai léger sert à tester la mémoire disponible, sans garantie sur 12 Go de mémoire vidéo.

### Entraîner pour Kandinsky dans v studio

**LoRA → Entraînement → Entraîner pour Kandinsky** utilise le brouillon courant et pilote Musubi localement. Le profil cible **Lite Base INT8**, pas Lite Distill. [Installation et premier essai](docs/entrainer-kandinsky.md).

### Casting réaliste pour les courts métrages

Sous **LoRA → Personnage → Personnage aléatoire · Photos réalistes**, tire un adulte fictif. Fixe un **portrait maître**, puis choisis parmi 12 vues. Chaque variante reprend le portrait maître comme référence. Compare les visages côte à côte avant d’ajouter une photo au LoRA. [Suivre le parcours photo pas à pas](docs/casting-photos.md).

Ce mode utilise **FLUX.2 Klein 4B distillé FP8** dans la même instance locale de ComfyUI. [Installer les fichiers dans les dossiers indiqués par ComfyUI](https://docs.comfy.org/tutorials/flux/flux-2-klein#flux-2-klein-4b-model-downloads) : modèle `flux-2-klein-4b-fp8.safetensors` (diffusion_models), encodeur `qwen_3_4b.safetensors` (text_encoders), VAE `flux2-vae.safetensors` (vae). Téléchargement initial d’environ 12 Go, pas inclus dans le kit. Démarrez ComfyUI et testez un portrait avant de compter sur le mode hors ligne. Les PNG restent dans `ComfyUI/output/v-studio-casting/`. Le modèle photo ne remplace ni Wan pour la vidéo, ni AI Toolkit pour l’entraînement. Les tests applicatifs simulent le moteur et ne mesurent pas la qualité ou la mémoire GPU.

## Structure

- `backend/app/main.py` : routes API et validation
- `backend/app/comfyui.py` : adaptateur HTTP ComfyUI
- `frontend/` : interface minimale React/Vite/TypeScript
- `workflows/` : exports API ComfyUI
- `config/` : exemple de configuration
- `data/` : fichiers locaux ignorés par Git


## Tests de l’archivage et des réglages

Après l'installation des dépendances Python, lancez `python -m unittest discover -s tests -v` depuis la racine du dépôt. Les tests simulent ComfyUI et n’utilisent ni GPU ni modèle.

## Plateau 3D : décor depuis une photo

Choisis le format du plan (paysage, portrait ou carré), puis ouvre **Plateau 3D → Décor depuis une photo → Ouvrir l’atelier**. **Essayer le couloir démo** charge une image de synthèse avec les repères déjà posés. Sinon, importe une photo JPG, PNG ou WebP de 20 Mo maximum. Elle est recadrée au centre dans le format choisi et gardée dans le navigateur, au même profil et à la même adresse locale. Aucun envoi au serveur, aucun modèle IA supplémentaire.

1. Trace deux arêtes parallèles qui partent en profondeur. Avec deux arêtes supplémentaires dans la direction perpendiculaire, le studio peut estimer l’angle de champ et l’inclinaison de la photo. Sans elles, il suppose un horizon droit et utilise l’angle renseigné.
2. Marque les deux extrémités d’une distance connue au sol (par exemple le seuil d’une porte), puis sa longueur en mètres.
3. Trace le pied de chaque volume : mur, pan avec passage ou fenêtre, ou bloc de mobilier. Choisis sa hauteur avant de tracer. Le sol reste plat et les grosses formes sont modifiables dans les réglages habituels du plateau.
4. Clique sur **Créer un nouveau plan 3D**. Le plan de départ reste intact. Utilise la superposition et son opacité pour comparer, ou duplique le plan pour changer de caméra. **Relais Blender** transfère les volumes et la caméra ; le PNG et le .blend n’incluent pas la photo.

Cette maquette n’invente pas le hors-champ, ne transfère pas les textures et ne corrige pas la distorsion d’un très grand-angle. Choisis une pièce avec des arêtes droites et un sol visible. Les tracés et la photo ne sont pas inclus dans une copie du dossier `data/`.

Le kit affiche son identifiant sur le Plateau 3D. Si un autre kit est déjà en cours d’exécution, le lanceur demande de fermer sa fenêtre serveur, sans arrêter ComfyUI ni fermer de programme lui-même.

## LoRA : partir d’une ou plusieurs photos

Ouvre **LoRA → Personnage → Depuis des photos**. Importe une photo principale nette et, si tu en as, jusqu’à deux photos différentes de la même personne. JPG, PNG ou WebP, 10 Mo max par fichier. Les photos d’origine ne changent pas. Donne un nom au personnage et précise, si nécessaire, les détails distinctifs à conserver.

- Choisis **Face**, **Trois-quarts**, **Profil gauche**, **Profil droit**, **Dos** ou **En pied**. **Générer cette vue** utilise la photo principale comme ancre d’identité à chaque rendu, sans repartir de la vue précédente. Les détails hors champ sont des propositions, pas une reconstruction fidèle.
- Compare à la photo principale et valide seulement les vues fidèles. Régénérer une proposition ne modifie pas la vue déjà validée. Coche les photos sources que tu veux réellement garder et **Ajouter les photos sélectionnées au LoRA**. Pour compléter un jeu importé à la main, confirme qu’il s’agit du même personnage.
- Tu peux préparer et ajouter les photos sources sans ComfyUI. Pour les nouvelles vues, démarre **ComfyUI local avec FLUX.2 Klein 4B** (les mêmes fichiers que pour Images et Casting réaliste). Les photos restent dans le navigateur ou, après un rendu, dans ComfyUI local. Le brouillon photo est séparé du brouillon dessin.
- Les légendes proposées sont modifiables. Utilise le même mot déclencheur pour toutes les images. Pour entraîner le LoRA, passe ensuite par le kit AI Toolkit ; le calcul n’est pas lancé par cet atelier.

## Vidéo : Wan hors ligne ou MiniMax en ligne

Dans **Vidéo → Moteur vidéo**, Wan 2.2 5B reste le choix par défaut et n’effectue aucune requête MiniMax. **MiniMax H3 · en ligne** est une option séparée : aide à choisir une variante H3 Lite (480p/768p) ou H3 (768p/2K), de 4 à 15 secondes, avec ou sans audio. Elle ne modifie pas les réglages Wan.

1. Crée une **clé API de paiement à l’usage** dans la [console MiniMax](https://platform.minimax.io/user-center/basic-information/interface-key). Suis les conditions et le [tarif officiel](https://platform.minimax.io/docs/pricing/overview#video). Colle la clé dans le champ prévu **sur ton ordinateur**. Ne la communique pas dans un chat. Le studio ne sauvegarde pas cette clé.
2. Prépare le texte et, si tu le veux, joins une image de départ puis une image de fin. L’image du mode Wan reste locale tant que tu ne cliques pas sur **Joindre l’image du mode Wan** puis sur la confirmation finale. Avec une image, MiniMax choisit le cadrage.
3. Clique sur **Préparer l’envoi à MiniMax**, vérifie les paramètres, puis sur **Confirmer l’envoi payant**. MiniMax reçoit le prompt et les images indiquées dans la confirmation. Rien n’est envoyé en changeant simplement de modèle et v studio n’achète pas de crédits.
4. Dans **Tâches MiniMax**, clique sur **Actualiser et récupérer le MP4** après le rendu. Le studio vérifie la même tâche et archive son MP4 lorsqu’il est prêt. Tu peux ensuite relire le résultat hors ligne depuis Vidéo ou Montage. Aucune actualisation en arrière-plan.
5. Si un envoi est incertain, vérifie la console MiniMax avant d’en soumettre un autre. Un changement de modèle, un rechargement de page ou la fermeture du studio n’annule pas une tâche déjà soumise.

La clé ne quitte le serveur local que pour l’API officielle MiniMax. Elle n’est pas incluse dans l’historique, les téléchargements ou le ZIP. Les paramètres et tâches sont archivés dans `data/minimax.sqlite3`, les résultats dans `data/clips/`. Ce mode n’installe pas de poids MiniMax en local. L’API de génération et de suivi est documentée par [MiniMax](https://platform.minimax.io/docs/api-reference/video-generation-v2-create).

### Kandinsky 6 Lite Distill INT8 (hors ligne)

Dans **Vidéo → Moteur vidéo**, choisis **Kandinsky 6 Lite Distill INT8 · local**. Le rendu peut partir d’un texte seul ou d’une image, avec une description sonore facultative. Ce profil utilise 121 images à 24 i/s (environ 5 secondes), en 864 × 480, et archive le MP4 avec son dans la bibliothèque commune. Wan reste le moteur par défaut. Kandinsky propose ses propres réglages : **Rapide** (640 × 352 en paysage), **Standard** (864 × 480) et **HD expérimentale** (1280 × 720), paysage/portrait/carré, 2/3/5 secondes, graine facultative et MP4 avec ou sans son. La HD change la résolution native, pas les dix étapes PiFlow. Pour une première comparaison, fixe la graine et garde la même image. Essaie Rapide, 2 s si la mémoire manque. Sans son, aucun décodeur audio n’est appelé ; le VAE vidéo reste requis.

Prépare d’abord [Kandinsky T8](https://github.com/T8mars/Comfyui-Kandinsky-T8#install) (0.1.4 ou plus récent) dans **la même instance de ComfyUI** que celle du studio. Place [le modèle Lite Distill INT8](https://huggingface.co/t8star/Kandinsky-Comfy/blob/main/diffusion_models/k6_lite_distill_int8_convrot.safetensors) dans `models/diffusion_models` et utilise le bouton **Download models** du [workflow d’installation Kandinsky T8](https://huggingface.co/t8star/Kandinsky-Comfy/tree/main/workflows) pour récupérer les encodeurs et décodeurs. Redémarre ComfyUI, puis teste le studio. Aucun modèle n’est inclus et v studio ne lance aucun téléchargement. Le moteur Kandinsky n’utilise que ComfyUI sur cet ordinateur.

Les graphes API MIT sont adaptés des exemples T8 [v0.1.4](https://github.com/T8mars/Comfyui-Kandinsky-T8/tree/v0.1.4/example_workflows/api). Le décodeur audio fourni par ce projet est CC BY-NC 4.0. Le VAE vidéo provient de [HunyuanVideo](https://github.com/Tencent-Hunyuan/HunyuanVideo/blob/main/LICENSE.txt), dont la licence territoriale exclut notamment l’Union européenne. La licence MIT des poids principaux ne couvre pas ces composants.

### Arrêter un plan ou guider sa dernière image

- **Vidéo → Moniteur → Arrêter le plan** cible le rendu Wan ou Kandinsky sélectionné, en attente ou en cours sur ton ComfyUI local. Si ComfyUI ne permet pas l’arrêt ciblé, le studio ne coupe pas sa file ni ses autres tâches. Les envois MiniMax déjà soumis ne sont pas annulables dans v studio.
- Avec **Wan 2.2 5B**, tu peux utiliser une image de départ et, après installation d’une [extension ComfyUI facultative](docs/images-debut-fin.md), une image de fin. Les deux images guident le rendu ; elles ne sont pas collées au MP4.
- Avec **MiniMax H3 ou H3 Lite**, le panneau en ligne peut envoyer les deux images après confirmation payante. Le mode **Kandinsky T8** du kit continue à utiliser une seule image de référence.
