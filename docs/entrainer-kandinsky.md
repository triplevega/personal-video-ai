# Entraîner un LoRA Kandinsky depuis v studio
Ce premier parcours expérimental entraîne **Kandinsky 6 Lite Base INT8**, puis applique le LoRA dans le même studio. **Lite Distill INT8 reste disponible pour les plans déjà configurés**, mais ne sert pas de base à cet entraînement : le moteur Musubi choisi ne sait pas entraîner sa variante PiFlow.

**Correctif 2026.12-entrainement-kandinsky.2 :** adapte en mémoire les noms du modèle INT8 T8 pour Musubi, et adapte les noms des poids LoRA au retour vers ComfyUI. Cela corrige `920 unmatched` sans modifier le modèle ni le dépôt Musubi. Le journal doit afficher « noms T8 adaptés à Musubi ».

## Installation unique (Windows)
1. Installe la [branche Kandinsky 6 du fork Musubi Tuner](https://github.com/AkaneTendo25/musubi-tuner/tree/502e356), selon son [guide Kandinsky](https://github.com/AkaneTendo25/musubi-tuner/blob/502e356/docs/kandinsky6.md#installation--インストール). L’environnement Python doit s’appeler `.venv` ou `venv` et se trouver dans le dossier du dépôt. Utilise un environnement **séparé** de ComfyUI. Il faut PyTorch CUDA adapté au GPU, Accelerate, les dépendances Kandinsky 6, Triton Windows compatible et le support bitsandbytes pour le cache de texte quantifié. N’installe pas ces paquets dans le Python livré avec v studio.
2. Prépare le [snapshot Kandinsky 6 Lite **non distillé**](https://huggingface.co/kandinskylab/Kandinsky-6.0-Lite-5s-Diffusers) dans un dossier local. L’atelier utilise `vae`, `audio_vae`, `text_encoder` et `text_encoder_2` dans ce dossier. Lance les téléchargements seulement après avoir lu les conditions du dépôt. Le codec audio est requis par le script de cache de Musubi même pour ce profil photo ; le profil n’entraîne pas le son. Ni moteur ni poids ne sont inclus dans le ZIP.
3. Installe [le fichier Lite Base INT8 du modèle T8](https://huggingface.co/t8star/Kandinsky-Comfy/blob/main/diffusion_models/k6_lite_int8_convrot.safetensors) dans la bibliothèque des modèles de ComfyUI que tu utilises déjà. Le Distill déjà installé peut rester à côté. Avec ComfyUI ouvert, v studio peut repérer automatiquement ce fichier pour l’entraînement. C’est le même fichier qui sera utilisé au rendu.
4. Dans v studio, termine les étapes **LoRA → Modèle → Images → Légendes**, puis à l’étape **Entraînement**, ouvre **Configurer le moteur (une fois)**. Colle le dossier du dépôt Musubi et celui des composants Lite. Laisse vide le chemin du fichier INT8 pour la détection automatique quand ComfyUI est ouvert. Clique **Vérifier et enregistrer**. Aucun téléchargement, aucune installation et aucun calcul ne sont lancés par cette vérification.

### Repère pour installer la version attendue
Si Git et Python sont déjà installés, tu peux récupérer le dépôt dans un nouveau dossier avec les commandes ci-dessous. Installe d’abord, dans cet environnement séparé, la version de PyTorch CUDA et de Triton Windows indiquée par le guide Musubi pour ta machine. Ne change pas l’installation de ComfyUI.

```powershell
git clone https://github.com/AkaneTendo25/musubi-tuner.git musubi-kandinsky
cd musubi-kandinsky
git checkout 502e356
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e ".[kandinsky6]"
```

Le chemin affiché par `Get-Location` dans ce dossier est celui à mettre dans **Dossier Musubi**. Une fois la préparation terminée, tu n’as plus besoin du terminal pour lancer les entraînements.

## Un premier essai
1. Commence avec au moins trois photos propres et variées du même personnage. Relis les légendes. Le même mot déclencheur du brouillon LoRA est ajouté à toutes les légendes, sans le répéter s’il est déjà en tête.
2. **Ferme ComfyUI pour libérer le GPU**, mais laisse v studio ouvert. Lance **Test GPU · 3 étapes**. Le serveur prépare les images et le texte localement avant de démarrer l’entraînement. Le test vise à vérifier la chaîne de calcul et produit des poids d’essai, pas une identité fidèle.
3. Le suivi indique l’étape active ; **Journal local** expose les messages du moteur. **Arrêter l’entraînement** arrête le processus lancé par v studio, sans couper les autres logiciels. Tu peux changer de rubrique ou recharger l’onglet sans perdre le suivi. L’équipe n’a pas validé la reprise d’une étape de calcul après arrêt ; tu peux relancer un nouveau test.
4. Si ça réussit, essaie **Projet · 200 étapes**. Les profils sont légers et expérimentaux ; on ne promet pas qu’ils tiennent sur 12 Go de VRAM ni qu’ils produisent un bon visage. Un échec de mémoire n’est pas un échec d’installation.
5. Pour rendre un essai, rouvre ComfyUI et clique **Utiliser dans Réalisation**. v studio vérifie le LoRA et l’ajoute à la bibliothèque **Lite Base**, puis le sélectionne sur ton plan actif avec le mot déclencheur. Le bouton ne lance pas un rendu. Commence avec **Rapide**, **2 s**, **sans son**, et compare une prise avec et sans LoRA à graine identique. Lite Base utilise le workflow T8 KSampler (50 étapes), plus lent que Distill.
6. Tu peux aussi garder le fichier via **Télécharger les poids**. Les entraînements et leurs caches restent dans `data/kandinsky-training` de ce kit ; les copies publiées restent dans le dossier LoRA local de ComfyUI. Le fichier `config/kandinsky-training.local.json` contient seulement les chemins enregistrés ; il n’est pas redistribué.

Le parcours et les graphes ont été vérifiés avec des calculs simulés. Le premier entraînement sur ton ROG est le test réel ; aucune dépendance GPU n’a été installée sur ton PC et aucun achat n’a été lancé.
