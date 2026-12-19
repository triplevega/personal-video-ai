# Rendre un plan avec un LoRA Kandinsky

Pour entraîner un personnage dans v studio, suis le [guide d’entraînement expérimental Lite Base](entrainer-kandinsky.md). Les poids entraînés sont publiés dans la bibliothèque Lite Base, séparément des LoRA Lite Distill. Le parcours ci-dessous concerne la bibliothèque Lite Distill.
1. Ouvre ComfyUI comme d’habitude. Tu n’as pas besoin d’y ouvrir ni de modifier un workflow.
2. Dans v studio, ouvre **Réalisation → Rendu** et choisis **Kandinsky 6 · Lite Distill INT8**.
3. Dans **LoRA de personnage ou de style**, clique **Importer un LoRA** et sélectionne ton fichier `.safetensors`. v studio vérifie les couches et leurs dimensions contre le modèle Kandinsky installé. Si elles correspondent et que ComfyUI indexe la copie, le LoRA est sélectionné pour le plan. L’original n’est pas déplacé et aucun rendu ne démarre.
4. Si l’auteur du LoRA fournit un mot déclencheur, renseigne-le dans **Mot déclencheur du LoRA**. Pour un premier essai, commence par **0,80**, **Rapide**, **2 s**, **sans son**. Tu peux aussi ajouter une image de départ dans **Images clés**. Génère, puis attends l’archivage du MP4 pour le retrouver dans **Montage → Plans disponibles**.
5. Pour comparer, fixe une graine dans **Comparer avec et sans LoRA**, rends une prise, puis choisis **Sans LoRA** et relance avec la même graine et les mêmes réglages. La copie du LoRA reste dans la liste pour les autres plans.

## Compatibilité et limites
- Un LoRA à la fois, configuré par plan. Seul **Kandinsky 6 Lite Distill INT8** utilise ces réglages. Rien n’est envoyé vers Runway ni vers le cloud.
- Il faut des **poids linéaires natifs ComfyUI pour Kandinsky 6 Lite Distill** : paires `lora_A/lora_B` ou `lora_down/lora_up` en Safetensors, avec les noms natifs et les dimensions du modèle. Maximum 384 Mio. Les fichiers Wan 2.2, FLUX ou Kandinsky Pro, les ZIP de photos, les modèles complets et les exports PEFT non convertis ne sont pas pris en charge. La vérification des dimensions ne garantit ni la qualité du visage ni le résultat d’un entraînement. Commence par un plan court.
- Cette rubrique **utilise** un LoRA existant ; l’entraînement expérimental Lite Base se fait dans l’onglet LoRA. Le ZIP de Mara est un jeu d’images, pas des poids. Le bouton d’export AI Toolkit reste destiné à Wan. Sans poids compatibles, tu peux utiliser une photo dans **Images clés → Image de départ**.
- v studio copie les poids dans un sous-dossier `v-studio-kandinsky` de la bibliothèque LoRA déclarée par ComfyUI local. Aucune modification du réglage ComfyUI, aucun déplacement de fichiers et aucun téléchargement de modèle. Si la liste est indisponible, démarre ComfyUI et actualise. Si ComfyUI ne signale pas ses dossiers, mets-le à jour avant l’import.
- Les contrôles du fichier, les deux graphes (texte et image de départ), l’interface et l’archivage ont été testés avec un moteur simulé. Le résultat d’un vrai LoRA sur le ROG reste à vérifier.

Sources : [validation LoRA de Kandinsky T8](https://github.com/T8mars/Comfyui-Kandinsky-T8/blob/v0.1.4/VALIDATION.md) et [nœud natif Load LoRA Model Only](https://github.com/Comfy-Org/workflow_templates/blob/main/site/knowledge/nodes/core/LoraLoaderModelOnly.md).
