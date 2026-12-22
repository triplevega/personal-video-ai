# Assistant vocal · v studio (version expérimentale)

Lecture de PDF et conversation avec Ollama et **WanGP (OmniVoice)**. C'est un assistant local, pas un accès au Dot ChatGPT, ni sa mémoire. La qualité et la vitesse dépendent de la machine. Les conversations fonctionnent à tour de rôle : enregistrement, transcription, envoi à Ollama, lecture par passages. Pas de conversation duplex ou de latence garantie.

## 1. Préparer WanGP une seule fois
- Ferme les rendus ComfyUI et WanGP. Ouvre WanGP 22.02 ou compatible MCP 2.1.
- Dans WanGP → roue dentée → Configuration → Agents, active **Enable MCP with Web UI**. Garde **127.0.0.1**, port **8000**. N'active pas l'accès au système de fichiers ni la publication sur le réseau. Enregistre, arrête puis relance WanGP via le Manager. Le serveur v studio est sur 5173 en version Windows.
- Si WanGP exige une authentification, conserve la protection : utilise son autorisation MCP documentée. Si une clé Bearer est disponible, copie `config/wangp.example.json` vers `config/wangp.local.json` dans v studio et renseigne ta clé localement. Pas de clé dans le chat. Si le serveur exige une procédure OAuth interactive non exposée par v studio, utilise WanGP directement en attendant une intégration compatible.
- Termine un premier rendu OmniVoice et une transcription dans WanGP avant ton voyage. Les modèles peuvent être téléchargés lors de la première utilisation. Pour une session strictement hors connexion, démarre WanGP en mode `--offline` selon son guide et vérifie avec Internet coupé.

## 2. Bibliothèque de voix
- Dans v studio → Assistant vocal → Actualiser les moteurs. Une API détectée ne signifie pas que les modèles sont déjà chargés.
- Coche la confirmation locale et de droit d'usage. Importe ton fichier audio de référence, jusqu'à 30 secondes, et sa transcription exacte. Enregistre une voix sous un nom distinct, puis Écouter la voix. Le fichier est converti en WAV PCM et enregistré dans `data/voice-profiles/` à côté du studio ; l'échantillon et les sorties/transcriptions sont transférés seulement au WanGP local, via sa galerie. WanGP peut garder les copies dans l'espace de travail local. Conserve le WAV original.
- V studio n'impose pas de voix à ChatGPT. Le modèle OmniVoice utilise des poids sous licence non commerciale : vérifie la licence avant une diffusion commerciale.

## 3. Bibliothèque PDF
- Importe un PDF de 20 Mo maximum, jusqu'à 300 pages et 450 000 caractères. Jusqu'à six documents et sous réserve du stockage navigateur disponible. Le texte extrait et la position restent localement dans le navigateur (sauvegarde Transfert incluse).
- Les pages comportant uniquement une image nécessitent une OCR préalable. L'ordre des blocs dans les PDF complexes peut nécessiter une correction ; utilise Lecture libre pour coller un passage. Le PDF d'origine est intact.
- Lire cette page / Lire à partir d'ici. Les passages sont générés séquentiellement, au plus 1100 caractères. Le bouton Arrêter suspend la lecture et demande l'arrêt de la génération WanGP qui appartient à cette lecture. Si une page n'a pas de texte, elle est ignorée. Si le lecteur n'a pas l'autorisation de démarrer automatiquement, clique sur Lecture. Le dernier passage peut être téléchargé ; l'intégralité d'un livre n'est pas exportée en un seul MP3.

## 4. Conversation
- Démarre Ollama, en mode sans cloud : `setx OLLAMA_NO_CLOUD 1` puis quitter complètement et relancer Ollama, si ce n'est pas déjà fait.
- Sélectionne un modèle installé de petite taille, coche le mode local sans cloud ; accès microphone à la demande (aucune écoute permanente).
- Parler au micro, Terminer l'enregistrement ; WanGP transcrit, puis tu peux relire/corriger le texte et cliquer Envoyer à Ollama. La case Enchaîner automatiquement après le micro envoie le texte sans ce clic supplémentaire. On attend la réponse texte courte avant de la lire. Ollama se décharge avant la synthèse, pour économiser la mémoire. Pas de micro pendant la réponse. Le dialogue de cette rubrique est temporaire ; Discussion Ollama reste disponible pour un historique écrit.
- En cas d'autorisation micro refusée dans l'application autonome, ouvre le même v studio dans le navigateur local à http://127.0.0.1:5173/#voice ; ou saisis le texte au clavier. La bibliothèque et les conversations écrites ne se synchronisent pas automatiquement entre profils.

Sources techniques : https://github.com/deepbeepmeep/WanGP/blob/57dacc42/docs/API.md ; https://github.com/k2-fsa/OmniVoice ; https://github.com/mozilla/pdf.js. Tous les calculs sont locaux, pas de service de synthèse distant. Premier essai réel du nouveau relais à effectuer sur Windows.

### Plusieurs voix (version bibliothèque)
La voix de la version précédente est automatiquement visible sous « Voix existante » ; son fichier `data/voice-reference.json` reste intact. Renomme-la si tu le souhaites, puis ouvre « + Ajouter une nouvelle voix » pour nommer chaque nouvel échantillon et saisir sa transcription exacte. La sélection est enregistrée localement. Elle s’applique à la lecture libre, aux PDF et aux réponses Ollama. On ne change pas de voix pendant une lecture en cours ; arrête d’abord la lecture. Le lecteur utilise toujours OmniVoice pour reproduire le timbre de l’échantillon, même si celui-ci a été créé avec un autre modèle. Il ne garantit pas une reproduction parfaite.
La commande Retirer enlève le profil sélectionné de la bibliothèque après confirmation ; elle ne supprime pas le fichier source choisi sur ton PC, ni les copies de la galerie WanGP. L’ancienne voix unique reste sauvegardée dans le fichier hérité. Sauvegarde le dossier `data` pour conserver les profils.
