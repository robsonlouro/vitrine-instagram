// Textos e escolhas da vitrine. Funções puras: nada aqui fala com rede ou banco.

export const AGENTS = Object.freeze({
  agendamento: Object.freeze({ id: 'agendamento', name: 'Agente de Agendamento', button: '📅 Agendamento', demo: 'marca, remarca e cancela horários (exemplo: uma barbearia)' }),
  vendas: Object.freeze({ id: 'vendas', name: 'Agente de Vendas', button: '🛒 Vendas', demo: 'monta o pedido, calcula o total e envia para a equipe (exemplo: uma pizzaria)' }),
});

export const CONTACT = 'contato';
export const SWITCH_PAYLOAD = 'menu';

// O Instagram corta o título do botão rápido em 20 caracteres.
export const MAX_BUTTON_TITLE = 20;

export const MENU_BUTTONS = Object.freeze([
  { title: AGENTS.agendamento.button, payload: 'agent:agendamento' },
  { title: AGENTS.vendas.button, payload: 'agent:vendas' },
  { title: '💬 Falar conosco', payload: CONTACT },
]);

export const SWITCH_BUTTON = Object.freeze({ title: '🔁 Trocar agente', payload: SWITCH_PAYLOAD });

export function menuText() {
  return [
    'Olá! Aqui você testa dois agentes de atendimento com IA:',
    '',
    `📅 ${AGENTS.agendamento.name}: ${AGENTS.agendamento.demo}.`,
    `🛒 ${AGENTS.vendas.name}: ${AGENTS.vendas.demo}.`,
    '',
    'Qual você quer testar? Toque num botão ou responda 1 (Agendamento), 2 (Vendas) ou 3 (falar com a gente).',
  ].join('\n');
}

export const agentIntro = (agent) => `Você está falando com o ${agent.name}. Pode escrever como falaria com a empresa. Para voltar ao menu, toque em "Trocar agente" ou escreva "menu".`;

export const CONTACT_TEXT = 'Pode escrever sua mensagem: a equipe responde pessoalmente por aqui, assim que possível. Para voltar a testar os agentes, escreva "menu".';

export const WAKING_TEXT = (agent) => `Só um instante, estou chamando o ${agent.name}... ⏳`;
export const UNAVAILABLE_TEXT = (agent) => `O ${agent.name} está indisponível agora. Tente de novo em alguns minutos ou escreva "menu".`;

const normalize = (text) => String(text ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').trim().replace(/\s+/g, ' ');

const MENU_WORDS = new Set(['menu', 'inicio', 'voltar', 'trocar', 'trocar agente', 'trocar de agente', 'sair']);
const TYPED_CHOICES = [
  [['1', 'agendamento', 'agente de agendamento', 'agendar', 'agenda'], 'agent:agendamento'],
  [['2', 'vendas', 'agente de vendas', 'venda', 'pedido', 'pedidos'], 'agent:vendas'],
  [['3', 'contato', 'falar conosco', 'falar com a gente', 'atendente', 'humano'], CONTACT],
];

// O que a mensagem pede à vitrine: voltar ao menu, escolher algo, ou nada (segue para o agente).
// Botões rápidos não aparecem no Instagram do computador, então os números e nomes digitados valem.
export function parseCommand({ text, payload }, { inMenu }) {
  const value = payload || null;
  if (value === SWITCH_PAYLOAD) return { type: 'menu' };
  if (value?.startsWith('agent:') && AGENTS[value.slice(6)]) return { type: 'agent', agent: AGENTS[value.slice(6)] };
  if (value === CONTACT) return { type: 'contact' };
  const said = normalize(text);
  if (MENU_WORDS.has(said)) return { type: 'menu' };
  // Fora do menu, "1" ou "vendas" podem ser parte da conversa com o agente.
  if (!inMenu) return { type: 'none' };
  for (const [words, choice] of TYPED_CHOICES) {
    if (words.includes(said)) return choice === CONTACT ? { type: 'contact' } : { type: 'agent', agent: AGENTS[choice.slice(6)] };
  }
  return { type: 'none' };
}
