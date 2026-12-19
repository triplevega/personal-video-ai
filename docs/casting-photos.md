# Créer une série de photos de casting réalistes

Dans **LoRA → Personnage → Personnage aléatoire · Photos réalistes**, tire un adulte fictif. Ce parcours reste indépendant de **Casting d’après un scénario**. Les anciens codes de croquis peuvent toujours être rejoués dans le champ de code. Le visage final est décidé par le portrait que tu valides.

1. Génère d’abord le portrait de face. Le mode **Photo détaillée** produit un PNG 768 × 1024 ; **Essai léger** produit un PNG 512 × 640 avec les mêmes poids FLUX.2 Klein 4B.
2. Valide le **portrait maître**, puis ajoute-le au jeu du LoRA s’il te convient.
3. Choisis une autre vue dans la **série de 12**, ou avance avec **Vue suivante**. Pour chaque génération, la référence est le portrait maître, pas la dernière variante, afin d’éviter la dérive en chaîne.
4. Compare les deux images côte à côte. Si le nez, les yeux ou la mâchoire changent, regénère cette vue. Garde les images une par une ; si une légende ne décrit pas le résultat, corrige-la à l’étape Légendes.
5. Termine le parcours du LoRA pour exporter les PNG et leurs légendes. Ce ZIP est un jeu d’entraînement, pas un modèle LoRA déjà entraîné.

Aucun modèle ni nœud supplémentaire. ComfyUI local doit être lancé, avec les mêmes fichiers qui servent à l’atelier Images. Mara Vale est une référence de rendu et de variété des prises de vue : ses photos ne sont pas incluses dans le générateur et aucun nouveau personnage ne la prend comme visage maître.

## Si le visage se répète ou si le profil ressemble à un trois-quarts

- **Tirer un autre visage** change plusieurs traits (forme du visage, nez, sourcils, yeux, menton, lèvres) et génère un portrait sans aucun lien vers le précédent. **Générer le portrait** garde la fiche courante. Une photo d’une autre identité peut être prévisualisée sans pouvoir se mélanger aux références du projet courant. **Revenir au visage du projet** reprend le portrait maître déjà utilisé dans le LoRA.
- Un **profil strict à 90°** ne montre qu’un œil et qu’un sourcil. Vérifie aussi le sens du nez. **Refaire ce profil** relance le calcul avec une graine différente et alterne la formulation sur la position de la caméra. Le moteur peut encore produire un trois-quarts : ne valide alors pas la case de contrôle.

## Légendes automatiques, sans connexion

Dès que tu gardes une photo, v studio propose une courte légende d’après la vue demandée (cadrage, angle, pose ou expression), pas d’après une analyse de ses pixels. À l’étape **Légendes**, regarde les photos et leurs textes côte à côte. Corrige seulement ce qui ne correspond pas au résultat avec **Modifier**, puis clique **Valider les légendes**. Le ZIP ajoute le mot déclencheur du projet sans le répéter s’il figure déjà au début du texte.

Pour des images importées, sélectionne en une fois leurs fichiers **.txt** dans l’étape Légendes (par exemple les douze légendes de Mara après extraction du ZIP). Les couples **mara_01.png** et **mara_01.txt** se retrouvent par leur nom. L’import ne remplace jamais un texte déjà présent, ignore les correspondances ambiguës, et n’invente pas de texte pour les photos ordinaires sans légende. Tout reste dans le navigateur.
