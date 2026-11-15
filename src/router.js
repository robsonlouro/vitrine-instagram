import { AGENTS, CONTACT_TEXT, MENU_BUTTONS, SWITCH_BUTTON, UNAVAILABLE_TEXT, WAKING_TEXT, agentIntro, menuText, parseCommand } from './menu.js';
import { safeError } from './log-safety.js';

// Decide o que responder a cada mensagem do Instagram:
// - no menu: escolha de agente ou contato; qualquer outra coisa mostra o menu;
// - com um agente: repassa ao agente e acrescenta o botão "Trocar agente";
// - em contato: fica em silêncio (a equipe responde pela caixa de mensagens do Instagram).
export function createRouter({ sessions, agents, log = console }) {
  const menu = () => [{ text: menuText(), buttons: MENU_BUTTONS }];

  // notify envia uma mensagem na hora (ex.: "só um instante"), antes das respostas finais.
  async function handle(event, { notify } = {}) {
    const { userId } = event;
    const session = await sessions.get(userId);
    const command = parseCommand(event, { inMenu: session.mode === 'menu' });

    if (command.type === 'menu') {
      await sessions.set(userId, 'menu');
      return menu();
    }
    if (command.type === 'contact') {
      await sessions.set(userId, 'contato');
      return [{ text: CONTACT_TEXT, buttons: [SWITCH_BUTTON] }];
    }
    if (command.type === 'agent') {
      await sessions.set(userId, command.agent.id);
      agents.warm?.(command.agent.id);
      return [{ text: agentIntro(command.agent), buttons: [SWITCH_BUTTON] }];
    }

    if (session.mode === 'contato') return [];
    const agent = AGENTS[session.mode];
    if (!agent) return menu();

    if (event.hasAttachment && !event.text && !event.payload) {
      return [{ text: 'Por enquanto entendo só mensagens de texto. Pode escrever?', buttons: [SWITCH_BUTTON] }];
    }
    try {
      const replies = await agents.ask(agent.id, event, { onRetry: () => notify?.({ text: WAKING_TEXT(agent), buttons: [] }) });
      if (!replies.length) return [];
      // "Trocar agente" sempre por último, depois dos botões do próprio agente.
      return replies.map((reply, index) => (index === replies.length - 1
        ? { text: reply.text, buttons: [...reply.buttons, SWITCH_BUTTON] }
        : reply));
    } catch (error) {
      log.error(`Falha ao falar com o ${agent.name}:`, safeError(error));
      return [{ text: UNAVAILABLE_TEXT(agent), buttons: [SWITCH_BUTTON] }];
    }
  }

  return { handle };
}
