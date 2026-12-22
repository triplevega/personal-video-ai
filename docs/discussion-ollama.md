# Discussion · Ollama

Dans la barre de v studio, ouvre **Ollama** puis **Actualiser les modèles**. Les modèles déjà téléchargés sont détectés sur le serveur Ollama local (`127.0.0.1:11434`). Aucun téléchargement automatique.

1. Active le mode local sans cloud d'Ollama, si ce n'est pas déjà fait : PowerShell, commande `setx OLLAMA_NO_CLOUD 1`, puis quitte entièrement Ollama près de l'horloge Windows et relance-le.
2. Ferme ComfyUI pendant la discussion pour libérer la mémoire du GPU.
3. Choisis un modèle installé. Coche la confirmation du mode local après l'avoir activé.
4. Écris ton message puis **Envoyer** (Entrée ; Maj+Entrée pour un retour à la ligne).

Tu peux conserver plusieurs discussions, modifier leur titre, exporter une discussion en Markdown ou la supprimer explicitement. Les brouillons et historiques restent dans le navigateur habituel de v studio. Le texte arrive progressivement ; « Interrompre la réponse » arrête la réception et garde le texte partiel reçu. Si une question reste sans réponse, « Réessayer » ne crée pas de doublon.

La mémoire de contexte du modèle est limitée aux échanges récents, mais l'historique complet demeure consultable (100 messages par discussion, 30 conversations au maximum). Le contexte de travail facultatif est transmis au modèle local avec la question. Dans **Série > Épisodes**, le bouton « Discuter de cet épisode avec Ollama » ouvre une discussion contextualisée, sans envoyer de message automatiquement et sans modifier le scénario.

Ce module n'exécute pas de commandes, d'outils, de recherche Web ni de rendu. Le partage d'un modèle local entre Discussion et Scénario est protégé par le même verrou. Par défaut, le relais demande le déchargement du modèle après la réponse ; tu peux lui demander de rester chargé deux minutes pour enchaîner les questions. La case de confirmation ne modifie pas les paramètres d'Ollama elle-même.

Documentation de l'API : https://docs.ollama.com/capabilities/streaming et https://docs.ollama.com/faq.
