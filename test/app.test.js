import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createApp } from '../src/app.js';

const config = { appSecret: 'app-secret', verifyToken: 'verificar-123', agentSecret: 'a'.repeat(24) };
const logs = [];
const quiet = { error: () => {}, warn: (m) => logs.push(m), info: (m) => logs.push(m) };
const sign = (raw) => `sha256=${createHmac('sha256', config.appSecret).update(raw).digest('hex')}`;

async function start({ handle = async (event) => [{ text: `eco: ${event.text}` }], send } = {}) {
  const sent = [];
  const handled = [];
  const router = { handle: async (event) => { handled.push(event); return handle(event); } };
  const instagram = { send: send || (async (userId, message) => { sent.push({ userId, message }); }) };
  const server = createApp({ config, router, instagram, log: quiet });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, sent, handled, close: () => new Promise((resolve) => server.close(resolve)) };
}

const webhookBody = (mid, text = 'oi', user = '111') => JSON.stringify({ object: 'instagram', entry: [{ id: 'IG1', messaging: [{ sender: { id: user }, recipient: { id: 'IG1' }, message: { mid, text } }] }] });
const until = async (check) => { for (let i = 0; i < 50 && !check(); i += 1) await new Promise((r) => setTimeout(r, 10)); };

test('verificação do webhook pelo painel do Meta', async (t) => {
  const app = await start();
  t.after(app.close);
  const ok = await fetch(`${app.base}/instagram/webhook?hub.mode=subscribe&hub.verify_token=verificar-123&hub.challenge=42`);
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), '42');
  assert.equal((await fetch(`${app.base}/instagram/webhook?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=42`)).status, 403);
});

test('mensagem assinada recebe 200 na hora e a resposta sai pelo Instagram', async (t) => {
  const app = await start();
  t.after(app.close);
  const raw = webhookBody('m1');
  const response = await fetch(`${app.base}/instagram/webhook`, { method: 'POST', headers: { 'x-hub-signature-256': sign(raw), 'content-type': 'application/json' }, body: raw });
  assert.equal(response.status, 200);
  await until(() => app.sent.length === 1);
  assert.deepEqual(app.sent, [{ userId: '111', message: { text: 'eco: oi' } }]);
  assert.ok(logs.includes('Webhook recebido: object=instagram, entradas=1, mensagens=1.'));
});

test('sem assinatura válida, nada é processado', async (t) => {
  const app = await start();
  t.after(app.close);
  const raw = webhookBody('m1');
  const response = await fetch(`${app.base}/instagram/webhook`, { method: 'POST', headers: { 'x-hub-signature-256': 'sha256=00' }, body: raw });
  assert.equal(response.status, 401);
  assert.equal(app.handled.length, 0);
  assert.ok(logs.some((m) => /assinatura não confere.*INSTAGRAM_APP_SECRET/.test(m)), 'avisa no log qual chave conferir');
  assert.ok(!logs.some((m) => m.includes('oi')), 'conteúdo da mensagem não vai para o log');
});

test('reenvio do Meta com o mesmo ID de mensagem não responde duas vezes', async (t) => {
  const app = await start();
  t.after(app.close);
  const raw = webhookBody('m-dup');
  for (let i = 0; i < 2; i += 1) await fetch(`${app.base}/instagram/webhook`, { method: 'POST', headers: { 'x-hub-signature-256': sign(raw) }, body: raw });
  await until(() => app.sent.length >= 1);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(app.handled.length, 1);
  assert.equal(app.sent.length, 1);
});

test('mensagens seguidas da mesma pessoa são respondidas na ordem', async (t) => {
  const delays = { primeira: 60, segunda: 0 };
  const app = await start({ handle: async (event) => { await new Promise((r) => setTimeout(r, delays[event.text])); return [{ text: event.text }]; } });
  t.after(app.close);
  for (const [mid, text] of [['a', 'primeira'], ['b', 'segunda']]) {
    const raw = webhookBody(mid, text);
    await fetch(`${app.base}/instagram/webhook`, { method: 'POST', headers: { 'x-hub-signature-256': sign(raw) }, body: raw });
  }
  await until(() => app.sent.length === 2);
  assert.deepEqual(app.sent.map((item) => item.message.text), ['primeira', 'segunda']);
});

test('/send: aviso do agente só com o segredo; fora da janela de 24 h vira erro claro', async (t) => {
  let fail = false;
  const sent = [];
  const app = await start({ send: async (userId, message) => {
    if (fail) throw Object.assign(new Error('fora'), { code: 10 });
    sent.push({ userId, message });
  } });
  t.after(app.close);
  const post = (headers, body) => fetch(`${app.base}/send`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  assert.equal((await post({}, { userId: '111', text: 'Seu pedido saiu!' })).status, 401);
  assert.equal((await post({ 'x-vitrine-secret': 'errado' }, { userId: '111', text: 'x' })).status, 401);
  assert.equal((await post({ 'x-vitrine-secret': config.agentSecret }, { userId: '111' })).status, 400);
  const ok = await post({ 'x-vitrine-secret': config.agentSecret }, { userId: '111', text: 'Seu pedido saiu!' });
  assert.equal(ok.status, 200);
  assert.deepEqual(sent, [{ userId: '111', message: { text: 'Seu pedido saiu!', buttons: [] } }]);
  fail = true;
  const late = await post({ 'x-vitrine-secret': config.agentSecret }, { userId: '111', text: 'x' });
  assert.equal(late.status, 502);
  assert.deepEqual(await late.json(), { ok: false, error: 'fora_da_janela' });
});
