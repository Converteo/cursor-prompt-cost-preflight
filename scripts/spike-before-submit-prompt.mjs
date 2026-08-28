// Spike manuel : remplacer temporairement la commande beforeSubmitPrompt par ce script.
// Si Cursor affiche le message tout en envoyant le prompt, continue:true + user_message
// fonctionne dans la version installée.
try {
  for await (const _chunk of process.stdin) {
    // Le spike ne lit volontairement aucune donnée utilisateur.
  }
  process.stdout.write(
    JSON.stringify({
      continue: true,
      user_message: "Spike Prompt Cost Preflight : le hook est chargé et l’envoi continue."
    })
  );
} catch {
  process.stdout.write(JSON.stringify({ continue: true }));
}
