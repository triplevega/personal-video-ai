# Atelier images — références multiples
Dans **Images** (également disponible dans Horreur), choisis FLUX.2 Klein 4B Rapide pour commencer.
- **Composition / cadrage** : facultatif, un croquis ou cadrage du Plateau 3D.
- **Personnages** : sélection multiple, éventuellement plusieurs vues d'un personnage ou plusieurs personnes. Précise sous chaque photo le rôle voulu (par exemple « personnage à gauche »).
- **Décors** : architecture, objets, matières.
- **Ambiance lumineuse** : lumière, contraste, palette de couleurs.

Clique sur les sélecteurs de fichiers ou dépose les fichiers directement dans leur catégorie. Au maximum six images en tout (PNG, JPEG, WebP, 10 Mo chacune). Les références sont numérotées, redimensionnées à 640 pixels maximum et transmises individuellement à ComfyUI local. Aucune image n'est envoyée sur Internet. Pour plusieurs références, le prompt donne la fonction de chacune et les nœuds natifs ReferenceLatent sont chaînés. Les indications orientent FLUX, mais ne constituent pas des masques ni des contraintes absolues d'identité ou de luminosité. Sur le ROG, commencer avec trois références et le profil Essai. Si la mémoire manque, réduire leur nombre.

Le générateur SD/SDXL standard garde son mode img2img à une composition ; Z-Image Turbo garde le mode texte seul. Le studio ne supprime pas automatiquement les références en changeant de moteur : choisis FLUX ou retire les références incompatibles.

Les vignettes restent dans la session de travail. Les images générées sont archivées comme avant, avec le type de références utilisé. Reprendre les réglages d'une image ne recharge pas les références d'origine. Les références et les précisions doivent être vérifiées avant de relancer.
