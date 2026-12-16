export const DEFAULT_WELCOME_MESSAGE = 'Hello! How can I help you?';

export function normalizeWelcomeMessage(value) {
  if (value === undefined || value === null) return DEFAULT_WELCOME_MESSAGE;
  if (typeof value !== 'string' || value.length > 500 || Buffer.byteLength(value,'utf8') > 2000 || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(value)) {
    throw new Error('Initial welcome message must be plain text up to 500 characters.');
  }
  return value.trim();
}
