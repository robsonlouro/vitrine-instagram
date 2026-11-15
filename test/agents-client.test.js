import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgentsClient } from '../src/agents-client.js';
import { createRouter } from '../src/router.js';
import { createMemorySessionStore } from '../src/session-store.js';

const SECRET = 'a'.repeat(24);
const ok = (replies) => ({ ok: true, status: 200, json: async () => ({ replies }) });
const status = (code) => ({ ok: false, status: code, json: async () => ({}) });

function client(responses, options = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  const wakes = [];
  const agents = createAgentsClient({ urls: { vendas: 'https://vendas.example/' }, secret: SECRET, fetchImpl, wakeImpl: async (id) => { wakes.push(id); }, retryDelayMs: 1, ...options });
  return { agents, calls, wakes };
}

test('agente acordando (502, rede) recebe novas tentativas e avisa uma vez só', async () => {
  const { agents, calls, wakes } = client([status(502), new TypeError('fetch failed'), ok([{ text: 'Oi!', buttons: [] }])]);
  let warned = 0;
  const replies = await agents.ask('vendas', { userId: '1', text: 'oi' }, { onRetry: () => { warned += 1; } });
  assert.deepEqual(replies, [{ text: 'Oi!', buttons: [] }]);
  assert.equal(calls.length, 3);
  assert.equal(warned, 1);
  assert.deepEqual(wakes, ['vendas'], 'pede ao Supabase para acordar o agente na primeira falha');
  assert.equal(calls[0].url, 'https://vendas.example/channels/instagram/messages');
  assert.equal(calls[0].init.headers['x-vitrine-secret'], SECRET);
});

test('erro definitivo (401, 429) não repete', async () => {
  for (const code of [401, 429]) {
    const { agents, calls } = client([status(code), ok([])]);
    await assert.rejects(agents.ask('vendas', { userId: '1', text: 'oi' }), new RegExp(String(code)));
    assert.equal(calls.length, 1);
  }
});

test('prazo total esgotado desiste com o último erro', async () => {
  let clock = 0;
  const { agents, calls } = client([status(502), status(503), status(504), status(502)], { totalMs: 100, retryDelayMs: 10, now: () => { clock += 30; return clock; } });
  await assert.rejects(agents.ask('vendas', { userId: '1', text: 'oi' }), /respondeu 50/);
  assert.ok(calls.length < 4, 'para antes de passar do prazo');
});

test('escolher o agente no menu já manda acordá-lo pelo Supabase', async () => {
  const { agents, calls, wakes } = client([]);
  const router = createRouter({ sessions: createMemorySessionStore(), agents, log: { error: () => {} } });
  await router.handle({ userId: '1', text: '', payload: 'agent:vendas' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(wakes, ['vendas']);
  assert.equal(calls.length, 0, 'não chama o agente direto quando o Supabase acorda');
});

test('sem Supabase, acorda com chamada direta; falha ao acordar só vira aviso', async () => {
  const calls = [];
  const direct = createAgentsClient({ urls: { vendas: 'https://vendas.example' }, secret: SECRET, fetchImpl: async (url) => { calls.push(url); return ok([]); } });
  direct.warm('vendas');
  assert.deepEqual(calls, ['https://vendas.example/']);
  const warnings = [];
  const broken = createAgentsClient({ urls: { vendas: 'https://vendas.example' }, secret: SECRET, wakeImpl: async () => { throw new Error('rpc fora'); }, log: { warn: (m) => warnings.push(m) } });
  broken.warm('vendas');
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.match(warnings[0], /rpc fora/);
});

test('enquanto o agente acorda, a pessoa recebe "só um instante" antes da resposta', async () => {
  const { agents } = client([status(502), ok([{ text: 'Cardápio...', buttons: [] }])]);
  const sessions = createMemorySessionStore();
  await sessions.set('1', 'vendas');
  const router = createRouter({ sessions, agents, log: { error: () => {} } });
  const notified = [];
  const replies = await router.handle({ userId: '1', text: 'oi' }, { notify: (message) => notified.push(message) });
  assert.match(notified[0].text, /Só um instante, estou chamando o Agente de Vendas/);
  assert.equal(replies[0].text, 'Cardápio...');
});
