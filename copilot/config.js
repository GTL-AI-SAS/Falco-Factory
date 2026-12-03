// Public endpoint and presentation settings for Falco Studio Copilot integration v2.
// Browser requests use the authenticated local Studio proxy; the endpoint here is
// retained as provenance and as the public Worker identity.
export const COPILOT_CHAT_ENDPOINT = "https://falco-studio-copilot.gtl-ai.workers.dev/chat";

export const falcoConfig = Object.freeze({
  endpoint: COPILOT_CHAT_ENDPOINT,
  assistantName: "Falco Studio Copilot",
  launcherLabel: "Falco Copilot",
  welcomeMessage: "I'm Falco Studio Copilot. I can inspect your local Falco projects, Cloudflare connections and deployed falco-* Workers, explain diagnostics, and help with operations that require your confirmation.",
  placeholder: "Ask about your projects, Workers or Studio…",
  timeoutMs: 28000,
  actionTimeoutMs: 120000,
  maxHistory: 8,
  actionProtocol: 3,
  maxWorkflowSteps: 5,
  confirmationTitle: "Confirm Studio operation",
  confirmLabel: "Confirm operation",
  cancelLabel: "Cancel",
  actionAttemptMessage: "I'm preparing the requested Studio operation.",
  actionCompletedMessage: "The Studio operation completed.",
  privacy: {
    url: "",
    notice: "Messages are sent to the deployed Copilot Worker and its configured AI provider. Studio actions run through this local session only after confirmation; Studio does not attach stored Wrangler credentials or provider API keys to chat messages."
  }
});
