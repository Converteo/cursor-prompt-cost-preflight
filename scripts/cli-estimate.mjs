import { estimatePrompt } from "../src/estimate.mjs";
import { formatMessage } from "../src/format-message.mjs";

function argumentsFrom(argv) {
  const result = { files: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--prompt") result.prompt = argv[++index] ?? "";
    else if (value === "--model") result.modelId = argv[++index] ?? "auto";
    else if (value === "--files") {
      while (argv[index + 1] && !argv[index + 1].startsWith("--")) result.files.push(argv[++index]);
    }
  }
  return result;
}

try {
  const options = argumentsFrom(process.argv.slice(2));
  if (!options.prompt) {
    process.stderr.write(
      'Usage : node scripts/cli-estimate.mjs --prompt "..." [--model modèle] [--files fichier ...]\n'
    );
    process.exitCode = 1;
  } else {
    const estimate = await estimatePrompt({}, { ...options, workspaceRoot: process.cwd() });
    process.stdout.write(`${formatMessage(estimate)}\n`);
  }
} catch {
  process.stderr.write("Estimation indisponible ; aucune donnée n’a été envoyée.\n");
  process.exitCode = 0;
}
