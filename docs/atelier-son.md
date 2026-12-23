# Atelier Son — v studio

Le studio audio ne remplace pas l'intégralité d'un DAW : il couvre les bandes-son courtes,
le sound design, la composition de boucles et le mixage sans abonnement, sur le PC.
FFmpeg et FFprobe (déjà utilisés par Montage) sont requis pour importer et calculer les
mixages. Le séquenceur et l'audition FM sont en JavaScript local, sans modèle ni GPU.

## Composer

1. Dans **Son**, crée un projet et nomme-le. Le séquenceur **Composeur 16 pas** propose
   quatre instruments originaux (basse, nappe, signal et percussions) et quatre exemples
   modifiables (Rituel, Tension SF, Néo-noir ambient, Drum & bass) ou un motif vide.
2. Choisis tempo, nombre de mesures, notes ou silences à chaque pas. Pour une voix FM,
   règle la note de base, le ratio, l'indice de modulation, la décroissance, le niveau et
   le panoramique. Les percussions proposent kick, snare et hat.
   Enveloppe ADSR avancée : attaque, décroissance, niveau et durée du maintien,
   relâchement. Le graphique montre les cinq valeurs sur l’amplitude. Un son
   activé se déclenche pour la durée programmée à chaque note, y compris au pad.
   Conserver la fin des notes après la boucle prolonge tous les stems de la même
   durée pour ne pas couper une extinction. Désactive l’ADSR pour retrouver le
   mode simple (les anciennes boucles restent identiques). La préécoute est un
   rendu de boucle, pas un séquenceur temps réel synchronisé au transport externe.
3. **Préparer l'écoute**, puis lance le lecteur. **Ajouter la boucle au projet** importe
   un WAV mixé. **Ajouter les pistes séparément** importe des stems, alignés sur le
   curseur du projet. Les patterns sont mémorisés dans ce profil.
4. **Activer MIDI USB** ouvre uniquement une entrée de notes MIDI sans SysEx. Choisis
   ton contrôleur connecté. Les Note On jouent directement l'instrument sélectionné.
   Avec **Programmer les pas au pad**, chaque note inscrit un pas et avance d'un pas.
   Ce n'est pas un enregistrement MIDI en temps réel ni une émulation fidèle du
   firmware M-VAVE FM-1. Les sons sont des implémentations originales de synthèse FM.
   Le MIDI dépend de l'autorisation de WebView2 et des pilotes Windows : essayer le
   studio à son URL localhost dans Edge/Chrome si la fenêtre autonome ne le permet pas.
   Les projets du navigateur peuvent différer de ceux de la fenêtre autonome.

## Mettre en scène le son

Importe un WAV/MP3/OGG/M4A ou un stem par piste ; place-le au curseur, glisse le bloc
ou règle sa position au millième de seconde. Renomme, coupe, duplique, règle volume,
panoramique, hauteur, fondus et filtres de fréquence, ou rends une piste muette.
Le preset **Chœur cathédrale (3 voix)** crée deux doublures légèrement décalées,
désaccordées et panoramiquées, avec réverbération. La réverbération utilise des réponses
impulsionnelles synthétiques stéréo originales (pièce, grande salle, cathédrale).
Les durées de réverbération sont approximatives et le mix s'arrête à la durée choisie.
La hauteur est traitée avec Rubber Band si disponible, sinon une transposition
suivie d'une correction du tempo. Les sources sont conservées.

Calcule le mix WAV stéréo 48 kHz. Un limiteur protège les crêtes ; l'écoute correspond
au dernier calcul, qui doit être relancé après modification. Le WAV peut être téléchargé
ou rendu disponible dans **Montage** : place le curseur, choisis Voix, Musique ou
Ambiance, puis **Importer le mix Son**. Cela ajoute une piste sans modifier les plans.

Maximum 16 pistes, 5 minutes par mix, 20 projets. Sources et WAV persistants dans
data/montage-pro/audio ; paramètres du projet dans le profil local, inclus dans la
sauvegarde Transfert. Sauvegarder le dossier data et les projets avant mise à jour.

## Palette Techstep / drum & bass

Les presets **Techstep sombre** (172 BPM) et **DnB atmosphérique** (166 BPM)
sont des motifs originaux, conçus pour les familles de sons du drum & bass du
début des années 2000, sans reproduction d'un morceau ni échantillon commercial.
Les quatre pistes restent entièrement éditables.

- Sélectionne Basse FM, Nappe FM ou Signal FM. Dans Palette de timbres, choisis
  Reese bass (deux oscillateurs désaccordés avec sub), Sub profond, Nappe analogique,
  FM métallique filtrée, ou FM classique (ancien moteur, inchangé).
- Désaccord en cents, filtre passe-bas en Hz, résonance, saturation, sub-octave,
  profondeur de mouvement et vitesse LFO modifient réellement le timbre synthétisé.
  L'enveloppe ADSR fonctionne avec les nouveaux timbres. Les sons peuvent être
  joués au pad via le même moteur de synthèse.
- En Percussions, Kit break synthétique et Techstep industriel génèrent des impacts
  en couches sans utiliser de samples. Hats superposés et Ghost snares ajoutent de
  petites frappes même sur des cases vides, en plus de la grille; les interrupteurs
  les désactivent. Swing décale les pas impairs, sans changer le tempo moyen.
- Pour une voix originale ou autorisée importée, **Voix radio sombre** règle la
  hauteur à -3 demi-tons, filtre les graves et aigus et donne une petite pièce.
  Ajuste librement ces valeurs ou rétablis Timbre neutre.
- Prépare l'écoute, puis ajoute les quatre pistes séparément au studio de mixage.
  Le réglage de la boucle et des timbres est conservé dans le profil.

## Répéter une boucle sur une seule piste

Sélectionne le bloc audio importé dans le Studio de mixage, puis coche
**Boucler jusqu’à la fin du projet** dans Montage et mixage. L'extrait délimité par
Début source / Fin source se répète automatiquement, sur la même piste,
depuis Position jusqu'à la durée du mix réglée en bas. La timeline affiche les
séparations des répétitions. La dernière répétition est coupée à la fin du mix.
Les fondus sont appliqués au début et à la fin de la piste entière ; les effets
restent continus. Aucun fichier source n'est modifié et aucune copie supplémentaire
n'est créée. Décoche la case pour retrouver un seul extrait. Recalcule le WAV.

## Bibliothèque de 50 motifs DnB originaux

Dans Son → Composeur, le menu déroulant **Bibliothèque · 50 templates DnB originaux**
regroupe dix motifs par famille (Techstep sombre, Atmosphérique, Rollers, Industriel,
Mélodique nocturne). Chaque template contient ses propres notes, tempo, timbres,
enveloppes, swing et batterie. Ils évoquent ces familles musicales sans transcrire ni
échantillonner une œuvre existante. **Préécouter le template** joue le motif sans
changer ta composition en cours. **Charger dans la groovebox** remplit les quatre
instruments avec le motif éditable. Le motif précédent est récupérable avec
**Revenir au motif précédent** ; les pistes déjà importées dans le studio de mixage
ne sont jamais remplacées. Après avoir édité un motif chargé, prépare l'écoute et
importe la boucle ou les pistes séparément comme d'habitude.

## Rack d'effets et nouvelles acoustiques

Sélectionne une piste et choisis **Acoustique et réverbération**. Dix choix :
aucune, studio court, pièce, plaque métallique, grande salle, tunnel, entrepôt,
salle sombre, cathédrale et caverne. Les six nouvelles réponses impulsionnelles
sont des simulations stéréo originales, avec réflexions et décroissances différentes.
Les trois anciens espaces restent inchangés.

Le nouvel onglet **Effets** permet de combiner égaliseur trois bandes, saturation,
bitcrusher, compresseur, un type de modulation (chorus, flanger ou phaser), et delay.
Réglages indépendants par piste, conservation des fichiers sources, aucune VST
supplémentaire. Les préréglages Break percutant, Reese saturée, Stab métallique,
Nappe large, Écho spatial, Voix radio et Grain numérique servent de points de départ,
pas de reconstitution de l'enregistrement d'un artiste.

- Delay : temps en ms, quantité, feedback, jusqu'à quatre répétitions. Noire, croche,
  croche pointée et double croche utilisent le tempo actuel de la groovebox pour
  calculer un délai fixe : les WAV déjà importés ne changent pas de tempo.
- Le bouton Activer les effets permet de comparer avec le rack désactivé sans perdre
  les réglages. Rack neutre réinitialise uniquement le rack, pas l'acoustique.
- Les effets sont calculés dans cet ordre : coupe / hauteur / boucle, filtres et EQ,
  compresseur, saturation, bitcrusher, fondus et position stéréo, modulation et delay,
  réverbération, puis mixage et limiteur.
- Ajuster à la fin des sons tient compte des queues de delay et réverbération.
  Recalcule le mix WAV après chaque changement pour entendre les effets.
