import { generateDashboard } from "../src/dashboard.mjs";

const workspaceRoot = process.argv[2] ?? process.cwd();
const target = await generateDashboard(workspaceRoot);
console.log(target);
