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
