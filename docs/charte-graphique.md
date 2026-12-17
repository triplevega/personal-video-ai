# v studio · Charte « Salle de montage »

Une interface sombre qui s’efface devant l’image. Les repères dans les coins du logo deviennent les marques du moniteur ; le vert du V permet de retrouver une action ou une sélection au premier regard.

| Couleur | Valeur | Usage |
| --- | --- | --- |
| Bleu Nuit | `#0C151D` | Fond général, navigation |
| Ardoise | `#13232D` | Panneaux de travail |
| Blanc Projecteur | `#ECF7F1` | Titres et texte principal |
| Brume | `#A3BCC5` | Aide, dates et repères |
| Menthe Signal | `#ACEED7` | Action principale, sélection, focus |
| Encre du logo | `#132D31` | Texte sur les boutons menthe |
| Ambre Veille | `#FFD59B` | Avertissements |
| Rose Alerte | `#FFBEB7` | Erreurs avec texte explicite |

**Typographie.** Inter local, normal et gras. Une monospace système pour les temps, dimensions et codes. Pas de police distante.

**Composants.** Panneaux de 13 px d’arrondi et commandes de 8 px ; icônes en trait. La commande principale est pleine, une commande secondaire reste sur fond sombre. Un contour clair annonce le focus clavier. Le texte, un repère ou une icône distingue l’état, sans s’en remettre à la couleur seule.

- **Vidéo** : reticule et moniteur neutres ; attention centrée sur la lecture et le rendu.
- **Montage** : durées en monospace, le segment sélectionné reçoit un trait menthe.
- **LoRA** : même fond et mêmes commandes dans le parcours, le croquis et le casting. Les palettes des personnages et les photos ne sont pas filtrées.
- **Intro** : le logo reste l’élément principal ; le mouvement réduit s’applique aussi aux transitions de l’interface.

Les variables sont réunies dans [theme.css](../frontend/src/theme.css). Les logos vectoriels restent dans [public](../frontend/public). La police Inter est jointe sous [licence SIL OFL](../frontend/public/fonts/OFL-Inter.txt). Cette charte ne modifie ni les calculs, ni les projets sauvegardés.
