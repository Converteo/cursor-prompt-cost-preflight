import { spawn } from "node:child_process";
import { effectiveTotalMaxUsd } from "./estimate.mjs";
import { usd } from "./format-message.mjs";

function runPowerShell(script) {
  return new Promise((resolve) => {
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true, stdio: "ignore" }
    );
    child.on("error", () => resolve(false));
    child.on("exit", (code) => resolve(code === 0));
  });
}

export async function maybeNotifyToast(estimate, { exceedsThreshold = false } = {}) {
  const notify = estimate.config?.notify ?? {};
  if (!notify.enabled || exceedsThreshold) return;
  const total = effectiveTotalMaxUsd(estimate);
  if (total < (notify.minThresholdUsd ?? 0.1)) return;
  const title = "Prompt Cost Preflight";
  const body = `${estimate.modelId} : ~${usd(total)} (seuil ${usd(estimate.config.warnThresholdUsd)})`;
  const escaped = body.replace(/'/g, "''");
  const script = `
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml("<toast><visual><binding template='ToastText02'><text id='1'>${title}</text><text id='2'>${escaped}</text></binding></visual></toast>")
$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('Prompt Cost Preflight').Show($toast)
`.trim();
  await runPowerShell(script);
}
