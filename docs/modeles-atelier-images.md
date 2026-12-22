# Choisir le modèle de l'Atelier images

Ouvre ComfyUI, puis Images (ou Horreur) dans v studio. Le menu **Modèle de génération**
interroge les listes de chargeurs de ComfyUI local. Clique sur **Actualiser les modèles**
après l'installation d'un fichier. Les dossiers de modèles supplémentaires configurés dans
ComfyUI (y compris les disques externes) sont utilisés sans déplacer ni télécharger de fichier.

- FLUX.2 Klein 4B Rapide (par défaut) et Base ; 9B Rapide et Base si les composants sont présents.
  La version Rapide utilise 4 étapes, la Base 20 (Essai) ou 50 (Détaillée), avec guidage 4.
  Les versions FP8 sont prioritaires ; un fichier de précision complète est accepté en alternative.
  Les 9B nécessitent l'encodeur Qwen 3 8B et davantage de mémoire. Les références FLUX
  utilisent le workflow ReferenceLatent existant. Voir [workflow officiel](https://github.com/Comfy-Org/workflow_templates/blob/main/templates/image_flux2_klein_image_edit_4b_base.json).
- Z-Image Turbo : modèle installé, Qwen 3 4B et VAE ae.safetensors, 8 étapes.
  Dans cette rubrique, génération texte seule. Une référence non retirée bloque le lancement.
  Voir [workflow officiel](https://github.com/Comfy-Org/workflow_templates/blob/main/templates/image_z_image_turbo.json).
- Checkpoints complets SD 1.5 / SDXL standard : sélection parmi les .safetensors présents
  dans le chargeur CheckpointLoaderSimple. La famille réelle ne peut pas être déduite du nom :
  ne pas sélectionner un modèle vidéo, inpaint, Turbo, LoRA, ou autre architecture.
  KSampler classique avec VAE et CLIP intégrés ; pour une référence, recadrage centré
  au format choisi puis img2img à 0,65. Certains checkpoints nécessitent des réglages particuliers.

Un modèle manquant n'est jamais remplacé silencieusement. Choisis Essai pour commencer.
Les nouveaux rendus archivent le modèle et le fichier utilisé ; les anciennes images restent
accessibles. Le bouton Reprendre les réglages restaure aussi le choix du modèle. La rubrique
Casting conserve son workflow FLUX initial. Aucun modèle, compte ou API distante n'est ajouté.
