# Série · développement hors ligne

L’onglet **Série** ne remplace ni Scénario, ni Réalisation, ni Références, ni les moteurs existants. Il permet de donner à un projet long un dossier de travail structuré.

- **Épisodes** : synopsis, question centrale, science et fiction, pistes de scènes, dialogues, dernière image. Archive huit versions récentes par épisode (restaurer conserve une version préalable).
- **Veille scientifique** : fiche avec article original, résultat, limites, statut scientifique, épisode et proposition de scène. Importer un bulletin JSON ne valide rien. Retenir la fiche après relecture puis cliquer « Ajouter au brouillon des scènes » ; cette action ne remplace pas le synopsis et archive une version préalable.
- **Bible narrative** : personnages, lieux, règles, thèmes et secrets. Les fiches « piste » ne sont pas des décisions de canon. Renseigner un épisode de révélation si nécessaire.
- **Direction artistique** : notes par épisode et association à une collection existante (ou création d’une collection). Ouvre la planche dans Références ; les images ne sont pas copiées dans le dossier JSON.
- **Continuité** : fil narratif, introduction, révélation, état, notes. Les vérifications sont structurelles, pas une analyse automatique des contradictions sémantiques.
- **Développer dans Scénario** ouvre ou crée un projet lié et actualise son contexte Série, sans remplacer ses textes existants. « Reprendre les textes depuis Scénario » permet le chemin inverse après confirmation et archivage préalable. Les moteurs locaux et les réglages d’Ollama restent volontaires ; aucune génération n’est lancée par le transfert.
- **Sauvegarder le dossier JSON** exporte tous les textes, fiches, états et versions. Importer remplace uniquement le dossier Série, après confirmation. Les collections d’images, rendus et projets Scénario restent indépendants. Sauvegarde-les séparément. Utilise le même profil de navigateur et la même adresse locale. Évite de modifier le dossier dans plusieurs onglets simultanément.

## Bulletin de veille

La veille peut être faite ailleurs, puis importée via un fichier JSON ou par copier-coller. Télécharge le modèle depuis l’onglet Veille. Format :

```json
{
  "schema": "v-studio:series-watch:1",
  "cards": [
    {
      "title": "Titre de l’étude",
      "date": "2026-01-01",
      "source": "Revue, auteurs",
      "url": "https://example.com/etude",
      "evidence": "À vérifier",
      "result": "Résultat observé",
      "limit": "Ce que l'étude ne démontre pas",
      "proposal": "Une piste de scène ou de dialogue",
      "episode": "S01E01"
    }
  ]
}
```

Valeurs d’`evidence` : `Résultat publié`, `Prépublication`, `Modèle théorique`, `Hypothèse`, `À vérifier`. Le code épisode doit exister ou être vide. L'import vérifie les champs et ignore les doublons (titre, source URL et épisode). Les cartes importées sont **À étudier**. Les URLs ne sont ouvertes qu'au clic.

## Données privées

Le code ne contient aucun scénario d’utilisateur. Si un kit personnel comprend une amorce locale `frontend/public/projets/serie/series.json` (et son équivalent dans `frontend/dist`), la première ouverture charge cette amorce uniquement si aucun dossier n’existe déjà. Ce fichier est ignoré par Git. Une installation ultérieure ne remplace pas les brouillons locaux ni n’envoie de données à un service externe.
