# Prompt Cost Preflight

Plugin Cursor local et fail-open qui estime, avant l’envoi, les tokens et le coût du
payload effectif : prompt saisi, pièces jointes texte, rules toujours actives, catalogue
de skills, configuration MCP, historique et baseline système.

Le plugin est un **observateur**. `beforeSubmitPrompt` ne prend pas en charge la
réécriture du prompt : aucun `updated_input` n’est émis.

## Prérequis et installation

- Node.js 18 ou plus récent, disponible dans le `PATH` de Cursor.
- Installer les dépendances à la racine :

```powershell
npm install
npm test
```

Ajoutez ensuite ce dossier comme plugin local avec `/add-plugin`, ou selon le mécanisme
de plugin local proposé par votre version de Cursor. Le manifest est
`.cursor-plugin/plugin.json` et référence `hooks/hooks.json`.

Pour un essai directement depuis la racine du dépôt comme hooks de projet, copiez ou
référencez le contenu de `hooks/hooks.json` dans `.cursor/hooks.json`. Les commandes
`node scripts/...` sont relatives à la racine du plugin/projet et fonctionnent sous
Windows sans shell Unix.

## Fonctionnement

`sessionStart` construit un cache dans
`.cursor/prompt-cost-preflight/context-cache.json`. `beforeSubmitPrompt` combine ce
cache avec le prompt, les pièces jointes et `transcript_path`, calcule une fourchette
output, puis stocke la prédiction. `afterAgentResponse` observe la taille de la réponse,
`stop` résout la prédiction et met à jour les facteurs EMA. `preCompact` applique un
facteur de réduction à l’historique.

Tous les scripts lisent du JSON sur stdin, écrivent uniquement du JSON sur stdout et
terminent en mode ouvert en cas d’erreur. Tous les hooks ont `failClosed: false`.

## Modes

Créez éventuellement `.cursor/prompt-cost-preflight.json` dans le projet :

```json
{
  "mode": "block",
  "locale": "fr",
  "warnThresholdUsd": 0.5,
  "forceKeyword": "!force",
  "baselineOverheadTokens": 2000,
  "includeCursorTokenRate": false,
  "maxAttachmentBytes": 524288,
  "logToFile": true,
  "compactionReductionFactor": 0.35,
  "learning": {
    "enabled": true,
    "useBillingApi": true,
    "emaAlpha": 0.15,
    "minSamplesBeforeApply": 5,
    "maxFactor": 2,
    "minFactor": 0.5,
    "retainDays": 90
  }
}
```

- `block` (défaut) : bloque si la borne haute de l’estimation dépasse
  `warnThresholdUsd`. Cursor affiche alors l’estimation et la raison du blocage dans
  le chat.
- `info` : envoie l’estimation via `user_message` avec `continue: true` et journalise
  localement. Cursor peut ignorer cet affichage.
- `notify` : même comportement, utile pour tester explicitement l’affichage selon la
  version de Cursor.

Même en mode `block`, une panne du plugin laisse passer le prompt.

### Modifier facilement le seuil

Le moyen le plus direct est de saisir dans le chat Cursor :

```text
!cost 0.25
```

Le hook intercepte cette commande localement, met à jour le seuil et affiche la
confirmation dans le chat sans appeler le modèle. Commandes disponibles :

```text
!cost 0.25    fixer le seuil et activer le blocage
!cost status  afficher le seuil et le mode actuels
!cost on      activer le blocage
!cost off     désactiver le blocage
```

La commande terminal reste disponible :

Depuis la racine du projet :

```powershell
npm run threshold -- 0.25
```

Cette commande active le mode `block` et fixe le seuil à 0,25 $. Les décimales avec
virgule sont aussi acceptées (`0,25`). Elle met à jour
`.cursor/prompt-cost-preflight.json`, que vous pouvez également modifier directement.
La modification est prise en compte au prochain prompt, sans redémarrer Cursor.

Pour autoriser ponctuellement un prompt bloqué, renvoyez-le avec `!force`. Le mot-clé
est configurable via `forceKeyword`.

## Calibration locale

Les données restent dans `{workspace}/.cursor/prompt-cost-preflight/` :

- `predictions.jsonl` : prédictions en attente ;
- `response-observations.jsonl` : sorties observées ;
- `resolutions.jsonl` : prédictions appariées aux consommations ;
- `calibration.json` : facteurs par modèle et type de tâche ;
- `stats.json` : MAE input et couverture de la fourchette output ;
- `events.jsonl` : événements de compaction.

L’appariement préfère `generation_id`, puis une proximité temporelle de ±30 secondes.
L’EMA utilise `alpha=0,15`, rejette les ratios hors de `[0,2 ; 5]`, borne les facteurs
à `[0,5 ; 2]` et ne les applique qu’après cinq échantillons.

### Source de vérité : les tokens réels des hooks

Les payloads `afterAgentResponse` et `stop` contiennent la consommation réelle du tour :
`input_tokens`, `output_tokens`, `cache_read_tokens` et `cache_write_tokens`. C’est la
source primaire de la calibration (`source: "hook-usage"` dans `resolutions.jsonl`), et
elle rend l’API billing inutile dans le cas courant. Le coût réel est recalculé à partir
de ces compteurs et de la grille tarifaire, en facturant séparément les tokens mis en
cache.

Ordre de préférence : `hook-usage` → billing API → transcript → réponse observée.

### Billing API (repli optionnel)

Utilisée seulement si les compteurs des hooks sont absents. L’intégration est
best-effort : le polling nécessite `CURSOR_USAGE_ENDPOINT` et `CURSOR_SESSION_TOKEN`
dans l’environnement du hook. Le module ne lit ni ne journalise de secrets. Ne stockez
jamais ce jeton dans le dépôt.

## CLI

Le moteur peut être utilisé sans hooks :

```powershell
node scripts/cli-estimate.mjs --prompt "Implémente ce changement" --model claude-4.6-sonnet
node scripts/cli-estimate.mjs --prompt "Analyse ces fichiers" --files src/a.js src/b.js
```

## Vérification manuelle dans Cursor

1. Installez le plugin local.
2. Dans **Customize > Hooks**, vérifiez les cinq hooks chargés.
3. Ouvrez le canal de sortie **Hooks** et envoyez un prompt court.
4. Vérifiez la création de `.cursor/prompt-cost-preflight/context-cache.json` et
   `predictions.jsonl`.
5. Après la réponse, vérifiez `response-observations.jsonl`, `resolutions.jsonl`,
   `calibration.json` et `stats.json`.
6. Testez un prompt avec pièce jointe, un projet avec rule `alwaysApply: true`, un
   `SKILL.md` et `.cursor/mcp.json`.

### Spike `user_message` avec `continue:true`

Ce point dépend de la version de l’interface Cursor et doit être validé manuellement.
Remplacez temporairement la commande `beforeSubmitPrompt` dans `hooks/hooks.json` par :

```json
{ "command": "node scripts/spike-before-submit-prompt.mjs", "timeout": 5, "failClosed": false }
```

Envoyez un prompt. Le prompt doit partir et le message « Spike Prompt Cost Preflight »
doit s’afficher. S’il ne s’affiche pas, consultez le canal **Hooks** et restaurez la
commande normale : l’estimation restera journalisée, mais l’affichage pre-submit n’est
pas garanti.

## Notes Windows

- Les chemins des hooks sont relatifs à la racine du plugin ; évitez de lancer les
  scripts depuis un autre répertoire.
- Node doit être visible par le processus Cursor. Vérifiez avec `node --version` dans
  le terminal intégré. Si `node` n’est pas dans le `PATH` de Cursor, pointez les
  commandes de `.cursor/hooks.json` vers `C:\Program Files\nodejs\node.exe`.
- Une entrée `PATH` mal fermée, par exemple `C:\Program Files\nodejs"`, empêche la
  résolution de `node` par son nom. Le chemin absolu contourne le problème.
- Cursor transmet `workspace_roots` au format URI, par exemple
  `/C:/Users/moi/projet`. `src/workspace.mjs` le normalise ; sans cette conversion tous
  les accès disque échouent et les hooks retournent silencieusement `continue: true`.
- Les écritures de cache et de calibration utilisent un fichier temporaire puis un
  renommage atomique.

## Limites connues

1. Une estimation avant exécution n’est jamais exacte : output, appels d’outils et
   cache read/write sont imprévisibles.
2. Les sous-agents génèrent plusieurs entrées de facturation et rendent l’appariement
   partiel.
3. L’appariement billing par timestamp est approximatif et pas toujours 1:1.
4. La visibilité de `user_message` avec `continue: true` doit être testée dans l’UI.
5. Le prompt système Cursor n’est pas exposé ; la baseline reste configurable et
   apprise.
6. La grille dans `config/model-pricing.json` est un instantané à maintenir lorsque les
   tarifs changent.
7. En mode Auto, le modèle routé peut être inconnu avant l’exécution ; un tarif médian
   est alors utilisé.
8. La compaction est modélisée par un facteur de réduction, pas reconstruite exactement.
9. La calibration significative nécessite au moins cinq exécutions.
10. Les pièces jointes binaires et celles dépassant 512 Kio par défaut sont ignorées.

## Confidentialité

Le plugin n’envoie aucune donnée par défaut. Les prompts, caches et statistiques restent
dans le workspace. Une requête réseau n’est tentée que si l’utilisateur fournit
explicitement l’endpoint et le jeton Billing dans l’environnement.
