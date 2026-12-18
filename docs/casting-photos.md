# Créer une série de photos de casting réalistes

Dans **LoRA → Personnage → Personnage aléatoire · Photos réalistes**, tire un adulte fictif ou ouvre **Personnage aléatoire · Croquis → Photos réalistes de ce personnage** pour reprendre les caractéristiques du croquis (pas ses pixels). Le visage final est décidé par le portrait que tu valides.

1. Génère d’abord le portrait de face. Le mode **Photo détaillée** produit un PNG 768 × 1024 ; **Essai léger** produit un PNG 512 × 640 avec les mêmes poids FLUX.2 Klein 4B.
2. Valide le **portrait maître**, puis ajoute-le au jeu du LoRA s’il te convient.
3. Choisis une autre vue dans la **série de 12**, ou avance avec **Vue suivante**. Pour chaque génération, la référence est le portrait maître, pas la dernière variante, afin d’éviter la dérive en chaîne.
4. Compare les deux images côte à côte. Si le nez, les yeux ou la mâchoire changent, regénère cette vue. Garde les images une par une ; si une légende ne décrit pas le résultat, corrige-la à l’étape Légendes.
5. Termine le parcours du LoRA pour exporter les PNG et leurs légendes. Ce ZIP est un jeu d’entraînement, pas un modèle LoRA déjà entraîné.

Aucun modèle ni nœud supplémentaire. ComfyUI local doit être lancé, avec les mêmes fichiers qui servent à l’atelier Images. Mara Vale est une référence de rendu et de variété des prises de vue : ses photos ne sont pas incluses dans le générateur et aucun nouveau personnage ne la prend comme visage maître.
