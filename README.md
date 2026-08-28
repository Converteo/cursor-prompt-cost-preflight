# Prompt Cost Preflight

Plugin Cursor local et fail-open qui estime, avant l’envoi, les tokens et le coût du
payload effectif : prompt saisi, pièces jointes texte, rules toujours actives, catalogue
de skills, configuration MCP, historique et baseline système.

Le plugin est un **observateur**. `beforeSubmitPrompt` ne prend pas en charge la
réécriture du prompt : aucun `updated_input` n’est émis.

**Version 0.2.0** — fourchette Auto, recommandations de modèle, sous-agents, commandes
`!cost` étendues, dashboard HTML et extension barre de statut optionnelle.

## Prérequis et installation

- Node.js 18 ou plus récent, disponible dans le `PATH` de Cursor.
- Installer les dépendances à la racine :

```powershell
npm install
npm test
```

Ajoutez ensuite ce dossier comme plugin local avec `/add-plugin`. Le manifest est
`.cursor-plugin/plugin.json` et référence `hooks/hooks.json`.

Pour un essai directement depuis la racine du dépôt comme hooks de projet, copiez ou
référencez le contenu de `hooks/hooks.json` dans `.cursor/hooks.json`. Sous Windows,
pointez vers `C:\Program Files\nodejs\node.exe` si `node` n’est pas dans le PATH Cursor.

## Fonctionnement

`sessionStart` construit un cache dans
`.cursor/prompt-cost-preflight/context-cache.json`. `beforeSubmitPrompt` combine ce
cache avec le prompt, les pièces jointes et `transcript_path`, calcule une fourchette
output (ajustée par `composer_mode`), puis stocke la prédiction. En mode **Auto**, une
fourchette min–max est calculée sur les modèles du pool `autoRoutedModels` ; le **blocage
utilise la borne haute du scénario le plus cher**. `subagentStop` agrège l’usage des
sous-agents ; `stop` résout la prédiction et met à jour l’EMA. `preCompact` enregistre
le mtime du transcript pour un re-tokenize au tour suivant.

Six hooks : `sessionStart`, `beforeSubmitPrompt`, `preCompact`, `afterAgentResponse`,
`subagentStop`, `stop`. Tous fail-open.

## Modes

Créez éventuellement `.cursor/prompt-cost-preflight.json` :

```json
{
  "mode": "block",
  "warnThresholdUsd": 0.5,
  "forceKeyword": "!force",
  "autoRoutedModels": ["composer-2.5", "gpt-5-mini", "claude-4.5-haiku", "grok-4.6-fast", "claude-4.6-opus"],
  "binaryAttachmentTokens": 1500,
  "composerModeFactors": { "agent": 1.35, "chat": 1.0, "ask": 0.85 },
  "sharedCalibrationPath": null,
  "notify": { "enabled": false, "minThresholdUsd": 0.1 },
  "learning": {
    "enabled": true,
    "minSamplesBeforeApply": 2,
    "maxFactor": 50,
    "outlierLimit": 200
  }
}
```

- `block` : bloque si la **borne haute** (pire cas Auto inclus) dépasse `warnThresholdUsd`.
- `info` / `notify` : journalise ; toast Windows si `notify.enabled`.

### Commandes `!cost`

```text
!cost 0.25              seuil + blocage actif
!cost status            seuil, mode, EMA, précision
!cost factor            facteurs EMA seuls
!cost reset             efface calibration et historiques
!cost reset keep        efface calibration, garde JSONL
!cost attachments 2mb   limite pièces jointes
!cost dashboard         génère dashboard.html
!cost on / off          active / désactive le blocage
```

Bypass blocage : ajouter `!force` au prompt (envoyé tel quel au modèle).

```powershell
npm run threshold -- 0.25
npm run dashboard
npm run prices -- --dry-run
```

## Calibration locale

Données dans `{workspace}/.cursor/prompt-cost-preflight/` :

- `predictions.jsonl`, `resolutions.jsonl`, `calibration.json`, `stats.json`
- `subagent-usage.jsonl` — usage agrégé des sous-agents
- `dashboard.html` — rapport généré par `!cost dashboard`

Calibration partagée org : définir `sharedCalibrationPath` vers un `calibration.json`
commun (merge au chargement, facteur avec le plus d’échantillons gagnant).

Source de vérité : tokens des hooks `afterAgentResponse` / `stop` / `subagentStop`.

## Extension barre de statut (optionnelle)

Voir [extension/README.md](extension/README.md). Affiche le dernier coût réel et le seuil
dans la barre de status Cursor/VS Code.

## Limites connues

1. Estimation pre-run jamais exacte (output, tools, cache).
2. `!force` ne peut pas être retiré du prompt (API Cursor).
3. Grille tarifaire : `npm run prices` ou mise à jour manuelle de `config/model-pricing.json`.
4. Toast Windows uniquement ; fail-open ailleurs.
5. Pièces jointes binaires : forfait `binaryAttachmentTokens` (défaut 1500).

## Confidentialité

Aucune donnée envoyée par défaut. Billing API uniquement si variables d’environnement
explicitement configurées.
