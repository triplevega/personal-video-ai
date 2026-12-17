type Stage = {
  id: string;
  title: string;
  summary: string;
  tasks: readonly (readonly [string, string])[];
  tip: string;
  link?: readonly [string, string];
  optional?: boolean;
};

export const stages: readonly Stage[] = [
  {
    id: 'setup', title: 'Préparer le studio', summary: 'Vérifie que tu peux travailler sans connexion.',
    tasks: [
      ['launch', 'Ouvre le kit extrait avec Lancer-Studio.exe ou Lancer-Studio.bat, pas les deux.'],
      ['models', 'Vérifie que ComfyUI et les poids Wan 2.2 5B sont installés. Si tu veux le Casting réaliste, prépare aussi ses poids FLUX.'],
      ['offline', 'Coupe le Wi-Fi et lance un plan test en mode Rapide pour valider l’installation.'],
    ],
    tip: 'Le mémo s’ouvre même si ComfyUI est arrêté. Les modèles doivent être téléchargés avant le départ.',
    link: ['#studio', 'Ouvrir Vidéo'],
  },
  {
    id: 'prepare', title: 'Écrire et découper', summary: 'Transforme ton idée en une courte liste de plans.',
    tasks: [
      ['pitch', 'Résume ton histoire en une phrase : qui, où, et quel détail change tout ?'],
      ['beats', 'Écris le début, le moment où tout bascule et la dernière image.'],
      ['shots', 'Pour chaque plan, note le cadrage, une action visible et la durée voulue.'],
      ['format', 'Choisis le même format d’image et la même cadence pour tous les plans.'],
    ],
    tip: 'Pour un premier essai : un plan large situe le lieu, un gros plan montre le détail étrange, puis un plan de réaction révèle ce qui vient de changer. Essaie les cadrages dans Plateau 3D.',
    link: ['#plateau', 'Ouvrir Plateau 3D'],
  },
  {
    id: 'cast', title: 'Créer le personnage', summary: 'Choisis un visage et des repères faciles à garder d’un plan à l’autre.',
    tasks: [
      ['concept', 'Dans LoRA, invente un personnage ou tire une fiche avec Personnage aléatoire.'],
      ['master', 'Pour un rendu réaliste, utilise Casting réaliste ou une image de référence existante. Dans le casting, valide le portrait maître.'],
      ['variants', 'Contrôle le visage sur plusieurs angles et note les repères à conserver : coiffure, tenue, accessoire.'],
    ],
    tip: 'Écarte les images où le visage ou la tenue dérivent. Un détail simple, comme un manteau gris, aide à reconnaître le personnage au montage.',
    link: ['#lora', 'Ouvrir LoRA et le casting'],
  },
  {
    id: 'adapt', title: 'Préparer un LoRA', summary: 'À faire si tu as besoin d’un personnage ou d’un style récurrent.',
    optional: true,
    tasks: [
      ['dataset', 'Ajoute des images cohérentes et variées, puis relis leurs légendes et le mot déclencheur.'],
      ['package', 'Exporte le ZIP d’entraînement depuis la rubrique LoRA.'],
      ['train', 'Entraîne le LoRA dans AI Toolkit, puis teste-le dans un workflow ComfyUI séparé.'],
    ],
    tip: 'v studio prépare le dossier : il n’entraîne ni n’applique le LoRA lui-même. Pour un premier film, tu peux passer cette étape.',
    link: ['#lora', 'Ouvrir LoRA'],
  },
  {
    id: 'generate', title: 'Générer les plans', summary: 'Fais un brouillon court, puis affine seulement les plans retenus.',
    tasks: [
      ['guide', 'Dans Vidéo, ouvre le tuto Wan 2.2 5B. Commence en Rapide, sur environ deux secondes.'],
      ['prompt', 'Décris un sujet, une action et un mouvement de caméra. Ajoute une image de départ si elle aide à garder le bon visage.'],
      ['quality', 'Compare les prises. Essaie Détaillée ou Qualité maximale sur les plans retenus, selon la mémoire disponible.'],
      ['archive', 'Ouvre les bons résultats dans le moniteur pour les archiver, puis vérifie leurs MP4.'],
    ],
    tip: 'Si un rendu manque de mémoire, raccourcis le plan ou redescends d’un niveau de qualité avant de réessayer.',
    link: ['#studio', 'Ouvrir Vidéo'],
  },
  {
    id: 'roughcut', title: 'Monter un aperçu', summary: 'Fais jouer les plans à la suite et vérifie que l’histoire se comprend.',
    tasks: [
      ['assemble', 'Dans Montage, ajoute les MP4 archivés et mets les plans dans le bon ordre.'],
      ['trim', 'Ajuste le Début et la Fin de chaque plan pour enlever les moments inutiles.'],
      ['review', 'Regarde la séquence entière et note les plans à regénérer ou les raccords à corriger.'],
    ],
    tip: 'Le montage ne modifie pas les MP4 d’origine. FFmpeg peut exporter un aperçu ; le ZIP Kdenlive transfère l’ordre des plans et les coupes, pas le son d’ambiance.',
    link: ['#montage', 'Ouvrir Montage'],
  },
  {
    id: 'finish', title: 'Finaliser et exporter', summary: 'Assemble la version finale dans Kdenlive, puis regarde le fichier exporté.',
    tasks: [
      ['edit', 'Exporte la séquence vers Kdenlive et importe le fichier .otio après extraction. Ajoute le son, les titres et les crédits. Sans import OTIO, utilise les MP4 et la liste des coupes du ZIP.'],
      ['export', 'Rends une version MP4 avec la cadence du projet.'],
      ['watch', 'Relis le MP4 du début à la fin : son, raccords, texte et dernière image.'],
      ['backup', 'Sauvegarde le MP4 final, le projet Kdenlive, les plans sources et les références.'],
    ],
    tip: 'Garde une copie séparée du projet et de ses médias. Un fichier projet seul ne contient pas forcément les vidéos et les sons.',
  },
];
