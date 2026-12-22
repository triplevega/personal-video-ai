# v studio · application Windows autonome (x64)

## Installation et premier lancement

1. Termine les rendus et entraînements. Ferme l’ancien serveur v studio (fenêtre
   noire Python/uvicorn), pas uniquement l’onglet du navigateur. Les moteurs
   ComfyUI et Ollama peuvent rester ouverts.
2. Fais une copie du dossier existant. Décompresse le kit complet dans **le même
   dossier parent** que ton v studio actuel, en acceptant de remplacer les
   fichiers de programme. Ne supprime ni `data`, ni `config/settings.json`, ni tes
   fichiers ComfyUI. N'écrase pas une installation située ailleurs sans sauvegarde.
3. Lance **v studio.exe**, et non Lancer-Studio.exe. La fenêtre Windows démarre
   son propre serveur sur 127.0.0.1:5173, puis affiche v studio avec WebView2.
   Python embarqué et bibliothèques WebView2 sont fournis, mais il faut le
   [runtime WebView2 Evergreen](https://developer.microsoft.com/microsoft-edge/webview2/)
   et .NET Framework 4.8 ou supérieur (inclus sur Windows 11). Aucun accès admin
   ni téléchargement automatique de modèle. L'exécutable n'est pas signé.
4. Facultatif : double-clique sur **Installer-v-studio.bat** depuis le dossier
   extrait pour créer les raccourcis Bureau et menu Démarrer. C'est une
   installation portable, pas un MSI. Lancer-Studio.exe/.bat restent disponibles
   si tu souhaites travailler dans ton navigateur.

## Importer tes projets du navigateur

Le premier écran est le transfert. Laisse la fenêtre Windows ouverte sur cet écran.
Dans **le navigateur et le profil d'origine**, ouvre `http://127.0.0.1:5173/transfert.html`.
Ne laisse pas d'autres onglets v studio ouverts pendant la sauvegarde/import.
Clique sur **Sauvegarder ce dossier (.vstudio)** et vérifie le téléchargement.
Reviens dans la fenêtre Windows, choisis le fichier, puis clique sur
**Importer sans écraser** et **Ouvrir v studio**. Le navigateur source ne change pas.

Si des projets existent déjà dans la fenêtre Windows, l'import par défaut
conserve les entrées en conflit. Pour remplacer seulement les entrées
correspondantes, sauvegarde le profil de destination d'abord et coche l'option
de remplacement. Le transfert est aussi disponible via la rubrique Transfert.
Les fichiers image File/Blob sont inclus avec leurs noms et leur contenu.
Le fichier contient des données de travail privées : garde-le localement.
Ne transfère pas un fichier de provenance inconnue.

La sauvegarde inclut les textes Série/Scénario/Ollama, collections de références,
plateau 3D, brouillons LoRA, image/film de Réalisation et montages stockés dans le
profil. Elle n'inclut ni les clés API non enregistrées ni les rendus archivés,
modèles, entraînements ou fichiers de configuration sur disque.
**Le dossier data reste indispensable** : sauvegarde-le séparément.
Le profil de la fenêtre Windows est conservé dans `data/desktop-profile`.
Ne supprime pas ce dossier pour mettre à jour l'application.

## Moteurs et fermeture

Démarre ComfyUI et Ollama comme d'habitude ; ils restent des programmes locaux
séparés et l'application ne les installe ni ne les arrête. L'ancien lanceur navigateur
peut encore démarrer ComfyUI Portable. Ferme v studio après la fin des rendus :
la fenêtre arrête uniquement le serveur qu'elle a démarré, pas les moteurs IA.
Les liens Internet ouvrent le navigateur habituel ; la recherche en ligne reste
facultative. Les téléchargements locaux (PNG, MP4, ZIP, dossier) utilisent
l'interface de téléchargement WebView2.

Si le démarrage échoue, lis `data/desktop-startup.log`. Si le port est déjà
utilisé, ferme seulement le serveur v studio ; ne termine pas un processus inconnu.
Les anciennes et nouvelles variantes ne doivent pas avoir deux serveurs sur le
même port. Pour retrouver le navigateur après un import, tu peux utiliser le
menu Transfert dans les deux sens.

## Construction du programme natif (développeur)

Avec le SDK .NET (Linux ou Windows), à partir de la racine du dépôt :

```sh
dotnet build scripts/desktop/VStudio.csproj -c Release -o desktop-build
```

Le projet cible .NET Framework 4.8, x64, et Microsoft.Web.WebView2 1.0.4022.49.
Copier v studio.exe, v studio.exe.config, Microsoft.Web.WebView2.Core.dll,
Microsoft.Web.WebView2.WinForms.dll, le chargeur x64 (runtimes/win-x64/native)
et les notices de licence du package NuGet dans le kit. Le chargeur peut
également être placé à côté de l'exécutable.
Construire l'interface via npm ci et npm run build dans frontend. La page
transfert.html fait partie du build Vite. Conserver Lancer-Studio.exe et le
Python embarqué des kits portables.
