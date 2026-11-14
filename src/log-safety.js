// Logs só com o que descreve a falha. Tokens do Meta (EAA..., IGAA...) e de bot do Telegram
// nunca vão para o log, mesmo que apareçam numa mensagem de erro ou URL.
const SAFE_FIELDS = ['name', 'message', 'code', 'status', 'type'];
const SECRETS = [/\b(?:EAA|IGAA|IGQV)[A-Za-z0-9_-]{20,}/g, /bot\d+:[A-Za-z0-9_-]+/g, /access_token=[^&\s]+/g];

export const redactSecrets = (text) => SECRETS.reduce((value, pattern) => value.replace(pattern, '<segredo>'), String(text));

export function safeError(error, depth = 0) {
  if (!(error instanceof Error) && (typeof error !== 'object' || error === null)) return { message: redactSecrets(error) };
  const summary = {};
  for (const field of SAFE_FIELDS) {
    const value = error[field];
    if (typeof value === 'string') summary[field] = redactSecrets(value);
    else if (typeof value === 'number' || typeof value === 'boolean') summary[field] = value;
  }
  if (error.cause && depth < 3) summary.cause = safeError(error.cause, depth + 1);
  return summary;
}
