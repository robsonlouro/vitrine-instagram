// Conversa com os agentes pela porta interna de cada um (POST /channels/instagram/messages).
// A vitrine não conhece regras de agendamento nem de pedidos: só repassa o texto e devolve a resposta.

export const AGENT_TIMEOUT_MS = 25_000;
// No plano gratuito do Render o agente dorme e leva até ~50 s para acordar; enquanto isso o Render
// responde 502/503/504 ou a conexão falha. A vitrine já respondeu 200 ao Meta, então pode esperar.
export const AGENT_TOTAL_MS = 75_000;
export const RETRY_DELAY_MS = 4_000;
const RETRYABLE_STATUS = new Set([502, 503, 504]);

function cleanReply(reply) {
  if (!reply || typeof reply.text !== 'string' || !reply.text.trim()) return null;
  const buttons = Array.isArray(reply.buttons)
    ? reply.buttons.filter((button) => typeof button?.title === 'string' && typeof button?.payload === 'string')
    : [];
  return { text: reply.text, buttons };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createAgentsClient({
  urls, secret, fetchImpl = fetch, wakeImpl = null, log = { warn: () => {} }, timeoutMs = AGENT_TIMEOUT_MS, totalMs = AGENT_TOTAL_MS, retryDelayMs = RETRY_DELAY_MS, now = () => Date.now(),
}) {
  const isConfigured = (agentId) => Boolean(urls[agentId] && secret);
  const base = (agentId) => urls[agentId].replace(/\/$/, '');

  // Acorda o agente: na escolha do menu e na primeira falha de uma mensagem. Pelo Supabase quando
  // configurado (chamada de fora do Render); senão, chamada direta (serve fora do Render e nos testes).
  function warm(agentId) {
    if (!isConfigured(agentId)) return;
    const wake = wakeImpl
      ? Promise.resolve().then(() => wakeImpl(agentId))
      : fetchImpl(`${base(agentId)}/`, { signal: AbortSignal.timeout(totalMs) });
    wake.catch((error) => log.warn(`Não consegui acordar o agente ${agentId}: ${error?.message || error}`));
  }

  async function attempt(agentId, body, limitMs) {
    try {
      const response = await fetchImpl(`${base(agentId)}/channels/instagram/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-vitrine-secret': secret },
        body,
        signal: AbortSignal.timeout(limitMs),
      });
      if (RETRYABLE_STATUS.has(response.status)) return { retry: true, error: new Error(`Agente ${agentId} respondeu ${response.status}.`) };
      if (!response.ok) return { error: new Error(`Agente ${agentId} respondeu ${response.status}.`) };
      return { response };
    } catch (error) {
      // Rede ou tempo esgotado: o agente pode estar acordando.
      return { retry: true, error };
    }
  }

  // Devolve a lista de respostas do agente; erro definitivo, prazo esgotado ou resposta torta viram exceção.
  // onRetry é chamado uma vez, na primeira nova tentativa, para a vitrine avisar a pessoa que vai demorar.
  async function ask(agentId, { userId, name, text, payload, messageId }, { onRetry } = {}) {
    if (!isConfigured(agentId)) throw new Error(`Agente ${agentId} não configurado.`);
    const body = JSON.stringify({ userId, name: name || null, text, payload: payload || null, messageId: messageId || null });
    const deadline = now() + totalMs;
    let warned = false;
    for (;;) {
      const remaining = deadline - now();
      const result = await attempt(agentId, body, Math.max(1, Math.min(timeoutMs, remaining)));
      if (result.response) {
        const data = await result.response.json();
        if (!Array.isArray(data?.replies)) throw new Error(`Resposta inválida do agente ${agentId}.`);
        return data.replies.map(cleanReply).filter(Boolean);
      }
      if (!result.retry || deadline - now() <= retryDelayMs) throw result.error;
      if (!warned) {
        warned = true;
        warm(agentId);
        await Promise.resolve(onRetry?.()).catch(() => {});
      }
      await sleep(retryDelayMs);
    }
  }

  return { ask, warm, isConfigured };
}
