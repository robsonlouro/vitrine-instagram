import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { parseWebhook, verifyChallenge, verifySignature } from './instagram.js';
import { safeError } from './log-safety.js';
import { officeBusy, officeError } from './office-telemetry.js';

export const WEBHOOK_PATH = '/instagram/webhook';
export const SEND_PATH = '/send';
const MAX_BODY_BYTES = 1024 * 1024;
const SEEN_LIMIT = 2000;

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) { reject(Object.assign(new Error('Corpo grande demais.'), { status: 413 })); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const sameSecret = (received, expected) => {
  if (!expected || typeof received !== 'string') return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

function reply(res, status, body = '', type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'content-type': type });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

// Servidor da vitrine. Responde 200 ao Meta antes de processar: o agente pode levar alguns
// segundos (IA), e o Meta reenvia mensagens que demoram. Reenvios são barrados pelo ID da mensagem.
export function createApp({ config, router, instagram, log = console }) {
  const seen = new Set();
  const queues = new Map();

  function firstTime(messageId) {
    if (!messageId) return true;
    if (seen.has(messageId)) return false;
    seen.add(messageId);
    if (seen.size > SEEN_LIMIT) seen.delete(seen.values().next().value);
    return true;
  }

  // Uma fila por pessoa: duas mensagens seguidas são respondidas na ordem em que chegaram.
  function enqueue(userId, task) {
    const previous = queues.get(userId) || Promise.resolve();
    const next = previous.then(task, task).finally(() => { if (queues.get(userId) === next) queues.delete(userId); });
    queues.set(userId, next);
    return next;
  }

  async function processEvent(event) {
    officeBusy('Encaminhando uma conversa do Instagram');
    try {
      instagram.rememberAccount?.(event.accountId);
      const replies = await router.handle(event, { notify: (message) => instagram.send(event.userId, message) });
      for (const message of replies) await instagram.send(event.userId, message);
    } catch (error) {
      log.error('Falha ao atender mensagem do Instagram:', safeError(error));
      officeError('Falha ao atender uma mensagem do Instagram');
    }
  }

  async function handleWebhook(req, res) {
    const raw = await readBody(req);
    if (!verifySignature(raw, req.headers['x-hub-signature-256'], config.appSecret)) {
      // Sem este aviso, chave errada no Render parecia "o Meta não manda nada".
      officeError('Webhook do Instagram recusado (assinatura)');
      log.warn(`Webhook recusado: assinatura ${req.headers['x-hub-signature-256'] ? 'não confere' : 'ausente'}. Confira INSTAGRAM_APP_SECRET (chave secreta do app no Meta).`);
      return reply(res, 401, 'assinatura inválida');
    }
    let body;
    try { body = JSON.parse(raw.toString('utf8')); } catch { return reply(res, 400, 'json inválido'); }
    reply(res, 200, 'EVENT_RECEIVED');
    const events = parseWebhook(body);
    // Só contagens e tipo, nunca o conteúdo das mensagens.
    const entries = Array.isArray(body?.entry) ? body.entry.length : 0;
    log.info(`Webhook recebido: object=${String(body?.object).slice(0, 30)}, entradas=${entries}, mensagens=${events.length}.`);
    const work = events.filter((event) => firstTime(event.messageId)).map((event) => enqueue(event.userId, () => processEvent(event)));
    return Promise.all(work);
  }

  // Avisos que partem do agente (ex.: "seu pedido saiu"), dentro da janela de 24 horas do Instagram.
  async function handleSend(req, res) {
    if (!sameSecret(req.headers['x-vitrine-secret'], config.agentSecret)) return reply(res, 401, 'não autorizado');
    let body;
    try { body = JSON.parse((await readBody(req)).toString('utf8')); } catch { return reply(res, 400, 'json inválido'); }
    if (typeof body?.userId !== 'string' || typeof body?.text !== 'string' || !body.text.trim()) return reply(res, 400, 'userId e text são obrigatórios');
    try {
      await instagram.send(body.userId, { text: body.text, buttons: Array.isArray(body.buttons) ? body.buttons : [] });
      return reply(res, 200, { ok: true }, 'application/json');
    } catch (error) {
      log.error('Falha ao enviar aviso pelo Instagram:', safeError(error));
      return reply(res, 502, { ok: false, error: error.code === 10 || error.code === 551 ? 'fora_da_janela' : 'falha_no_envio' }, 'application/json');
    }
  }

  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (req.method === 'GET' && url.pathname === '/') return reply(res, 200, 'Vitrine online');
      if (req.method === 'GET' && url.pathname === WEBHOOK_PATH) {
        const challenge = verifyChallenge(url.searchParams, config.verifyToken);
        return challenge === null ? reply(res, 403, 'token inválido') : reply(res, 200, challenge);
      }
      if (req.method === 'POST' && url.pathname === WEBHOOK_PATH) return await handleWebhook(req, res);
      if (req.method === 'POST' && url.pathname === SEND_PATH) return await handleSend(req, res);
      return reply(res, 404, 'not found');
    } catch (error) {
      log.error('Erro na requisição:', safeError(error));
      if (!res.headersSent) reply(res, error.status || 500, 'erro');
    }
  });
}
