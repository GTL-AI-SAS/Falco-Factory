export const PROVIDER_KEY_NAMES = Object.freeze({
  openai: 'OPENAI_API_KEY',
  gemini: 'GEMINI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
});

export const LIVE_PROVIDERS = Object.freeze(Object.keys(PROVIDER_KEY_NAMES));

export function providerKeyName(provider) {
  const name = PROVIDER_KEY_NAMES[provider];
  if (!name) throw new Error('Unsupported AI provider.');
  return name;
}

export function providerLabel(provider) {
  return ({ openai: 'OpenAI', gemini: 'Gemini', anthropic: 'Anthropic', mock: 'Mock (legacy)' })[provider] ?? 'Unknown provider';
}
