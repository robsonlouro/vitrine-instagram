import { createHmac, timingSafeEqual } from 'node:crypto';
import { MAX_BUTTON_TITLE } from './menu.js';

// Instagram API: webhook de mensagens e envio pelo Graph API.
// Apps novos do Meta usam o "login unificado" (14/11/2026): token de usuário do sistema, que não
// expira, aceito em graph.facebook.com (graph.instagram.com recusa esse token). O envio vai para
// /<ID da conta do Instagram>/messages. Host e versão são configuráveis porque a documentação
// desse fluxo ainda é incompleta.
const GRAPH_HOST = process.env.INSTAGRAM_GRAPH_HOST || 'graph.facebook.com';
const GRAPH_VERSION = process.env.INSTAGRAM_GRAPH_VERSION || 'v25.0';
export const GRAPH_URL = `https://${GRAPH_HOST}/${GRAPH_VERSION}`;
export const MAX_TEXT_BYTES = 1000;
export const MAX_QUICK_REPLIES = 13;

// O Meta assina o corpo cru com o App Secret (cabeçalho X-Hub-Signature-256: sha256=<hex>).
export function verifySignature(rawBody, header, appSecret) {
  if (!appSecret || typeof header !== 'string' || !header.startsWith('sha256=')) return false;
  const expected = Buffer.from(createHmac('sha256', appSecret).update(rawBody).digest('hex'));
  const received = Buffer.from(header.slice(7));
  return received.length === expected.length && timingSafeEqual(received, expected);
}

// Verificação do webhook no painel do Meta (GET com hub.mode, hub.verify_token e hub.challenge).
export function verifyChallenge(query, verifyToken) {
  if (!verifyToken) return null;
  const ok = query.get('hub.mode') === 'subscribe' && query.get('hub.verify_token') === verifyToken;
  return ok ? query.get('hub.challenge') : null;
}

// Só mensagens de pessoas: ignora eco das nossas próprias mensagens, leitura, reação etc.
export function parseWebhook(body) {
  if (!body || body.object !== 'instagram' || !Array.isArray(body.entry)) return [];
  const events = [];
  for (const entry of body.entry) {
    for (const item of entry.messaging || []) {
      const message = item.message;
      if (!message || message.is_echo || message.is_deleted || !item.sender?.id) continue;
      const text = typeof message.text === 'string' ? message.text : '';
      const payload = message.quick_reply?.payload || null;
      events.push({
        accountId: entry.id,
        userId: String(item.sender.id),
        messageId: message.mid || null,
        text,
        payload,
        hasAttachment: Array.isArray(message.attachments) && message.attachments.length > 0,
      });
    }
  }
  return events;
}

// Corta no limite de bytes sem quebrar um caractere (emojis e acentos têm mais de 1 byte).
export function fitText(text, maxBytes = MAX_TEXT_BYTES) {
  const value = String(text ?? '');
  if (Buffer.byteLength(value) <= maxBytes) return [value];
  const parts = [];
  let current = '';
  for (const line of value.split('\n')) {
    const candidate = current ? `${current}\n${line}` : line;
    if (Buffer.byteLength(candidate) <= maxBytes) { current = candidate; continue; }
    if (current) parts.push(current);
    current = '';
    let rest = line;
    while (Buffer.byteLength(rest) > maxBytes) {
      let cut = rest.length;
      while (Buffer.byteLength(rest.slice(0, cut)) > maxBytes) cut -= 1;
      parts.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    current = rest;
  }
  if (current) parts.push(current);
  return parts;
}

export function buildMessages(userId, { text, buttons = [] }) {
  const parts = fitText(text);
  const quickReplies = buttons.slice(0, MAX_QUICK_REPLIES).map((button) => ({
    content_type: 'text', title: [...button.title].slice(0, MAX_BUTTON_TITLE).join(''), payload: String(button.payload).slice(0, 1000),
  }));
  // Os botões vão na última parte, que é a que fica embaixo na conversa.
  return parts.map((part, index) => ({
    recipient: { id: userId },
    message: index === parts.length - 1 && quickReplies.length ? { text: part, quick_replies: quickReplies } : { text: part },
  }));
}

async function graphError(response, what) {
  const detail = await response.json().catch(() => ({}));
  const error = new Error(`Instagram recusou ${what} (${response.status}): ${detail?.error?.message || 'sem detalhe'}`);
  error.status = response.status;
  error.code = detail?.error?.code;
  return error;
}

// accountId: ID da conta do Instagram (INSTAGRAM_ACCOUNT_ID). Sem ele, usa o ID que veio no
// webhook (entry.id) da última mensagem recebida.
export function createInstagramClient({ accessToken, accountId = null, fetchImpl = fetch, graphUrl = GRAPH_URL }) {
  let knownAccountId = accountId;
  const auth = { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' };

  function rememberAccount(id) {
    if (!knownAccountId && id) knownAccountId = String(id);
  }

  async function send(userId, reply) {
    if (!accessToken) throw new Error('INSTAGRAM_ACCESS_TOKEN não configurado.');
    if (!knownAccountId) throw new Error('ID da conta do Instagram desconhecido: configure INSTAGRAM_ACCOUNT_ID.');
    for (const body of buildMessages(userId, reply)) {
      const response = await fetchImpl(`${graphUrl}/${knownAccountId}/messages`, { method: 'POST', headers: auth, body: JSON.stringify(body) });
      if (!response.ok) throw await graphError(response, 'a mensagem');
    }
  }

  // Assina as mensagens da conta para este app. Sem isso o Meta não chama o webhook.
  async function subscribe(fields = ['messages']) {
    if (!knownAccountId) throw new Error('ID da conta do Instagram desconhecido: configure INSTAGRAM_ACCOUNT_ID.');
    const response = await fetchImpl(`${graphUrl}/${knownAccountId}/subscribed_apps?subscribed_fields=${fields.join(',')}`, { method: 'POST', headers: auth });
    if (!response.ok) throw await graphError(response, 'a assinatura do webhook');
    return response.json().catch(() => ({}));
  }

  return { send, subscribe, rememberAccount, get accountId() { return knownAccountId; } };
}
