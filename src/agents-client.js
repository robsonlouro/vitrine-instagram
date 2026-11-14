// Conversa com os agentes pela porta interna de cada um (POST /channels/instagram/messages).
// A vitrine não conhece regras de agendamento nem de pedidos: só repassa o texto e devolve a resposta.

export const AGENT_TIMEOUT_MS = 25_000;

function cleanReply(reply) {
  if (!reply || typeof reply.text !== 'string' || !reply.text.trim()) return null;
  const buttons = Array.isArray(reply.buttons)
    ? reply.buttons.filter((button) => typeof button?.title === 'string' && typeof button?.payload === 'string')
    : [];
  return { text: reply.text, buttons };
}

export function createAgentsClient({ urls, secret, fetchImpl = fetch, timeoutMs = AGENT_TIMEOUT_MS }) {
  const isConfigured = (agentId) => Boolean(urls[agentId] && secret);

  // Devolve a lista de respostas do agente; erro de rede, tempo esgotado ou resposta torta viram exceção.
  async function ask(agentId, { userId, name, text, payload, messageId }) {
    if (!isConfigured(agentId)) throw new Error(`Agente ${agentId} não configurado.`);
    const response = await fetchImpl(`${urls[agentId].replace(/\/$/, '')}/channels/instagram/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-vitrine-secret': secret },
      body: JSON.stringify({ userId, name: name || null, text, payload: payload || null, messageId: messageId || null }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`Agente ${agentId} respondeu ${response.status}.`);
    const body = await response.json();
    if (!Array.isArray(body?.replies)) throw new Error(`Resposta inválida do agente ${agentId}.`);
    return body.replies.map(cleanReply).filter(Boolean);
  }

  return { ask, isConfigured };
}
