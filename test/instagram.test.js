import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { buildMessages, createInstagramClient, fitText, parseWebhook, verifyChallenge, verifySignature } from '../src/instagram.js';
import { createAgentsClient } from '../src/agents-client.js';
import { redactSecrets, safeError } from '../src/log-safety.js';

const SECRET = 'app-secret-de-teste';
const sign = (raw, secret = SECRET) => `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;

test('assinatura do Meta: aceita a certa e recusa adulterada, ausente ou com outro segredo', () => {
  const raw = Buffer.from('{"object":"instagram"}');
  assert.equal(verifySignature(raw, sign(raw), SECRET), true);
  assert.equal(verifySignature(Buffer.from('{"object":"instagran"}'), sign(raw), SECRET), false);
  assert.equal(verifySignature(raw, undefined, SECRET), false);
  assert.equal(verifySignature(raw, sign(raw, 'outro'), SECRET), false);
  assert.equal(verifySignature(raw, sign(raw), ''), false, 'sem App Secret, nada passa');
});

test('verificação do webhook devolve o challenge só com o token certo', () => {
  const query = (token) => new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': token, 'hub.challenge': '123' });
  assert.equal(verifyChallenge(query('certo'), 'certo'), '123');
  assert.equal(verifyChallenge(query('errado'), 'certo'), null);
  assert.equal(verifyChallenge(query(''), ''), null);
});

test('lê mensagens e botões rápidos; ignora eco, leitura e reação', () => {
  const body = {
    object: 'instagram',
    entry: [{ id: 'IG1', messaging: [
      { sender: { id: '111' }, recipient: { id: 'IG1' }, message: { mid: 'm1', text: 'oi' } },
      { sender: { id: '111' }, recipient: { id: 'IG1' }, message: { mid: 'm2', text: '🛒 Vendas', quick_reply: { payload: 'agent:vendas' } } },
      { sender: { id: 'IG1' }, recipient: { id: '111' }, message: { mid: 'm3', text: 'eco', is_echo: true } },
      { sender: { id: '111' }, recipient: { id: 'IG1' }, read: { mid: 'm1' } },
      { sender: { id: '111' }, recipient: { id: 'IG1' }, reaction: { mid: 'm1', reaction: 'love' } },
      { sender: { id: '111' }, recipient: { id: 'IG1' }, message: { mid: 'm4', attachments: [{ type: 'image' }] } },
    ] }],
  };
  const events = parseWebhook(body);
  assert.deepEqual(events.map((event) => [event.messageId, event.text, event.payload, event.hasAttachment]), [
    ['m1', 'oi', null, false], ['m2', '🛒 Vendas', 'agent:vendas', false], ['m4', '', null, true],
  ]);
  assert.deepEqual(parseWebhook({ object: 'page', entry: [] }), []);
});

test('texto longo é dividido no limite de 1000 bytes, sem quebrar acento nem emoji', () => {
  const long = Array.from({ length: 60 }, (_, i) => `Linha ${i} com acentuação e 🍕`).join('\n');
  const parts = fitText(long);
  assert.ok(parts.length > 1);
  assert.ok(parts.every((part) => Buffer.byteLength(part) <= 1000));
  assert.equal(parts.join('\n'), long);
  const noBreaks = 'ã'.repeat(700);
  assert.ok(fitText(noBreaks).every((part) => Buffer.byteLength(part) <= 1000));
  assert.equal(fitText(noBreaks).join(''), noBreaks);
});

test('botões vão só na última parte e com título cortado em 20 caracteres', () => {
  const messages = buildMessages('111', { text: 'x'.repeat(1500), buttons: [{ title: 'Um título comprido demais aqui', payload: 'p' }] });
  assert.equal(messages.length, 2);
  assert.equal(messages[0].message.quick_replies, undefined);
  assert.deepEqual(messages[1].message.quick_replies, [{ content_type: 'text', title: 'Um título comprido d', payload: 'p' }]);
});

test('envio pelo login unificado: graph.facebook.com, /<conta>/messages e Bearer token', async () => {
  const requests = [];
  const ok = createInstagramClient({ accessToken: 'EAAtoken', accountId: '1784', fetchImpl: async (url, init) => { requests.push({ url, init }); return { ok: true, json: async () => ({}) }; } });
  await ok.send('111', { text: 'oi' });
  assert.match(requests[0].url, /^https:\/\/graph\.facebook\.com\/v\d+\.\d\/1784\/messages$/);
  assert.equal(requests[0].init.headers.authorization, 'Bearer EAAtoken');
  assert.deepEqual(JSON.parse(requests[0].init.body), { recipient: { id: '111' }, message: { text: 'oi' } });
  const refused = createInstagramClient({ accessToken: 't', accountId: '1', fetchImpl: async () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'outside of allowed window', code: 10 } }) }) });
  await assert.rejects(refused.send('111', { text: 'oi' }), (error) => error.code === 10 && /outside of allowed window/.test(error.message));
});

test('sem INSTAGRAM_ACCOUNT_ID, usa a conta da primeira mensagem recebida, e só ela', async () => {
  const urls = [];
  const client = createInstagramClient({ accessToken: 't', fetchImpl: async (url) => { urls.push(url); return { ok: true, json: async () => ({}) }; } });
  await assert.rejects(client.send('111', { text: 'oi' }), /INSTAGRAM_ACCOUNT_ID/);
  client.rememberAccount('IG1');
  client.rememberAccount('IG2');
  await client.send('111', { text: 'oi' });
  assert.match(urls[0], /\/IG1\/messages$/);
});

test('assinatura do webhook de mensagens na conta', async () => {
  const calls = [];
  const client = createInstagramClient({ accessToken: 't', accountId: '1784', fetchImpl: async (url, init) => { calls.push({ url, method: init.method }); return { ok: true, json: async () => ({ success: true }) }; } });
  assert.deepEqual(await client.subscribe(['messages']), { success: true });
  assert.match(calls[0].url, /\/1784\/subscribed_apps\?subscribed_fields=messages$/);
  assert.equal(calls[0].method, 'POST');
});

test('cliente dos agentes manda o segredo e aceita só respostas no formato combinado', async () => {
  const calls = [];
  const agents = createAgentsClient({
    urls: { vendas: 'https://vendas.example/' },
    secret: 's'.repeat(24),
    fetchImpl: async (url, init) => { calls.push({ url, init }); return { ok: true, json: async () => ({ replies: [{ text: 'Oi', buttons: [{ title: 'A', payload: 'a' }, { title: 1 }] }, { text: '' }] }) }; },
  });
  const replies = await agents.ask('vendas', { userId: '111', text: 'oi' });
  assert.equal(calls[0].url, 'https://vendas.example/channels/instagram/messages');
  assert.equal(calls[0].init.headers['x-vitrine-secret'], 's'.repeat(24));
  assert.deepEqual(replies, [{ text: 'Oi', buttons: [{ title: 'A', payload: 'a' }] }]);
  assert.equal(agents.isConfigured('agendamento'), false);
  await assert.rejects(agents.ask('agendamento', { userId: '1', text: 'x' }), /não configurado/);
});

test('logs não mostram tokens do Meta nem do Telegram', () => {
  const text = 'falhou com IGAAabcdefghijklmnopqrstuvwxyz0123 e bot123:ABCdef_ghi e ?access_token=xyz&a=1';
  assert.equal(redactSecrets(text), 'falhou com <segredo> e <segredo> e ?<segredo>&a=1');
  const logged = safeError(new Error('x', { cause: new Error('EAAabcdefghijklmnopqrstuvwxyz') }));
  assert.equal(logged.cause.message, '<segredo>');
});
