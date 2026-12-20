# Wan 2.2 Rapid I2V · GGUF local

Ce moteur est indépendant de Wan 5B, Kandinsky et Runway. Il ne modifie aucun modèle installé et ne déclenche aucun achat. La version v10 communautaire n’est plus maintenue par son auteur ; le parcours v studio a été testé en simulation et doit être validé sur ton GPU.

## 1. Préparer ComfyUI
1. Dans ComfyUI Desktop, installe **ComfyUI-GGUF**, auteur **city96**, via le gestionnaire de nœuds si disponible. Sinon, suis l’installation pour ton édition de ComfyUI dans [le dépôt du nœud](https://github.com/city96/ComfyUI-GGUF). Au redémarrage, recherche **Unet Loader (GGUF)**. Ne réinstalle pas ComfyUI en version portable juste pour cela.
2. Télécharge [le GGUF I2V v10 NSFW Q3_K](https://huggingface.co/befox/WAN2.2-14B-Rapid-AllInOne-GGUF/blob/main/v10/wan2.2-i2v-rapid-aio-v10-nsfw-Q3_K.gguf) et place-le dans **models/unet** du dossier de modèles utilisé par ton ComfyUI. Le fichier Q4_K disponible dans le même dépôt est facultatif. Ne prends pas un fichier T2V, Mega, ou Wan 5B.
3. Vérifie que **umt5_xxl_fp8_e4m3fn_scaled.safetensors** est dans **models/text_encoders** et **wan_2.1_vae.safetensors** dans **models/vae**. Tu peux reprendre les fichiers qui portent exactement ces noms s’ils sont déjà présents. [Fichiers Comfy-Org](https://huggingface.co/Comfy-Org/Wan-2.2/tree/main/split_files). Le GGUF ne contient ni l’encodeur ni le VAE ; le VAE du Wan 5B n’est pas celui demandé ici.
4. Redémarre ComfyUI. Dans **v studio → Réalisation → Rendu → Wan 2.2 Rapid I2V**, choisis **Q3_K** et clique sur **Vérifier l’installation**. Le bouton indique les fichiers que ComfyUI ne voit pas sans envoyer d’image.

## 2. Premier rendu
1. Dans **Images clés**, choisis une image de départ. Le mode Rapid ne prend ni image de fin ni son.
2. Dans **Rendu**, choisis **Rapide**, **Paysage**, **≈ 2 s**. Le premier essai utilise 480 × 272 à 16 images/s. Le profil Détaillée monte à 832 × 480 en paysage et demande davantage de mémoire. Ferme Ollama pour libérer la mémoire vidéo.
3. Décris un mouvement simple sur ton image et lance le rendu. Le MP4 local est archivé dans **Prises**, puis peut rejoindre la séquence du film. Le plan de test peut être une animation neutre, par exemple un rideau éclairé qui bouge.
4. Si ça échoue, regarde d’abord la console ComfyUI : relève le type du nœud et le message exact, pas seulement « Échec du rendu ». Q3_K est un point de départ pour le ROG, pas une garantie de VRAM.

Références : [paramètres du modèle v10](https://huggingface.co/Phr00t/WAN2.2-14B-Rapid-AllInOne), [workflow Wan 14B I2V ComfyUI](https://docs.comfy.org/tutorials/video/wan/wan2_2#wan2-2-14b-i2v-image-to-video-workflow-example). Les calculs et les références restent sur le PC. Pour des scènes intimes, utilise des personnages adultes fictifs ou des personnes majeures qui ont explicitement donné leur accord pour cet usage.
