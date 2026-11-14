import test from 'node:test';
import assert from 'node:assert/strict';
import { AGENTS, CONTACT_TEXT, MAX_BUTTON_TITLE, MENU_BUTTONS, SWITCH_BUTTON, menuText, parseCommand } from '../src/menu.js';
import { createRouter } from '../src/router.js';
import { createMemorySessionStore } from '../src/session-store.js';

const quiet = { error: () => {} };
function fakeAgents(handler = async () => [{ text: 'Oi! Qual pizza?', buttons: [] }]) {
  const calls = [];
  return { calls, ask: async (agentId, event) => { calls.push({ agentId, event }); return handler(agentId, event); } };
}
const msg = (text, payload = null) => ({ userId: 'u1', text, payload, messageId: null, hasAttachment: false });

test('botões cabem no limite de 20 caracteres do Instagram', () => {
  for (const button of [...MENU_BUTTONS, SWITCH_BUTTON]) assert.ok([...button.title].length <= MAX_BUTTON_TITLE, button.title);
});

test('o menu apresenta os dois agentes pelo nome e o contato', () => {
  const text = menuText();
  assert.match(text, /Agente de Agendamento/);
  assert.match(text, /Agente de Vendas/);
  assert.deepEqual(MENU_BUTTONS.map((button) => button.payload), ['agent:agendamento', 'agent:vendas', 'contato']);
});

test('primeira mensagem mostra o menu', async () => {
  const router = createRouter({ sessions: createMemorySessionStore(), agents: fakeAgents(), log: quiet });
  const [reply] = await router.handle(msg('oi'));
  assert.equal(reply.text, menuText());
  assert.deepEqual(reply.buttons, MENU_BUTTONS);
});

test('escolher Vendas pelo botão e depois conversar vai para o agente, com "Trocar agente" no fim', async () => {
  const sessions = createMemorySessionStore();
  const agents = fakeAgents(async () => [{ text: 'Resumo', buttons: [{ title: 'Confirmar pedido', payload: 'order:confirm:k' }] }]);
  const router = createRouter({ sessions, agents, log: quiet });
  const [intro] = await router.handle(msg('🛒 Vendas', 'agent:vendas'));
  assert.match(intro.text, /Agente de Vendas/);
  assert.deepEqual(intro.buttons, [SWITCH_BUTTON]);
  assert.equal((await sessions.get('u1')).mode, 'vendas');

  const [reply] = await router.handle(msg('uma grande de calabresa'));
  assert.equal(agents.calls[0].agentId, 'vendas');
  assert.equal(agents.calls[0].event.text, 'uma grande de calabresa');
  assert.deepEqual(reply.buttons, [{ title: 'Confirmar pedido', payload: 'order:confirm:k' }, SWITCH_BUTTON]);
});

test('no computador, sem botões: "1", "2" e "3" escolhem no menu', async () => {
  const sessions = createMemorySessionStore();
  const router = createRouter({ sessions, agents: fakeAgents(), log: quiet });
  await router.handle(msg('1'));
  assert.equal((await sessions.get('u1')).mode, 'agendamento');
  await router.handle(msg('menu'));
  await router.handle(msg('Vendas'));
  assert.equal((await sessions.get('u1')).mode, 'vendas');
});

test('com um agente, "2" é conversa com o agente, não troca de agente', async () => {
  const sessions = createMemorySessionStore();
  await sessions.set('u1', 'agendamento');
  const agents = fakeAgents();
  const router = createRouter({ sessions, agents, log: quiet });
  await router.handle(msg('2'));
  assert.equal(agents.calls.length, 1);
  assert.equal((await sessions.get('u1')).mode, 'agendamento');
});

test('"menu" ou o botão "Trocar agente" voltam ao menu', async () => {
  const sessions = createMemorySessionStore();
  await sessions.set('u1', 'vendas');
  const router = createRouter({ sessions, agents: fakeAgents(), log: quiet });
  const [reply] = await router.handle(msg('🔁 Trocar agente', 'menu'));
  assert.equal(reply.text, menuText());
  assert.equal((await sessions.get('u1')).mode, 'menu');
  await sessions.set('u1', 'vendas');
  await router.handle(msg('Menu'));
  assert.equal((await sessions.get('u1')).mode, 'menu');
});

test('"Falar conosco" avisa uma vez e depois fica em silêncio para a equipe responder', async () => {
  const sessions = createMemorySessionStore();
  const agents = fakeAgents();
  const router = createRouter({ sessions, agents, log: quiet });
  const [reply] = await router.handle(msg('💬 Falar conosco', 'contato'));
  assert.equal(reply.text, CONTACT_TEXT);
  assert.deepEqual(await router.handle(msg('quero contratar para minha loja')), []);
  assert.equal(agents.calls.length, 0, 'mensagem de contato não vai para agente nenhum');
  const [back] = await router.handle(msg('menu'));
  assert.equal(back.text, menuText());
});

test('agente fora do ar vira aviso, sem derrubar a vitrine', async () => {
  const sessions = createMemorySessionStore();
  await sessions.set('u1', 'agendamento');
  const errors = [];
  const router = createRouter({ sessions, agents: fakeAgents(async () => { throw new Error('timeout'); }), log: { error: (...args) => errors.push(args) } });
  const [reply] = await router.handle(msg('quero cortar o cabelo'));
  assert.match(reply.text, /Agente de Agendamento está indisponível/);
  assert.deepEqual(reply.buttons, [SWITCH_BUTTON]);
  assert.equal(errors.length, 1);
});

test('foto ou áudio sem texto pede para escrever', async () => {
  const sessions = createMemorySessionStore();
  await sessions.set('u1', 'vendas');
  const agents = fakeAgents();
  const router = createRouter({ sessions, agents, log: quiet });
  const [reply] = await router.handle({ ...msg(''), hasAttachment: true });
  assert.match(reply.text, /só mensagens de texto/);
  assert.equal(agents.calls.length, 0);
});

test('payload desconhecido não escolhe agente', () => {
  assert.deepEqual(parseCommand({ text: 'x', payload: 'agent:hacker' }, { inMenu: true }), { type: 'none' });
  assert.equal(parseCommand({ text: 'oi', payload: 'agent:vendas' }, { inMenu: false }).agent, AGENTS.vendas);
});
