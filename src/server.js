import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { createApp } from './app.js';
import { createAgentsClient } from './agents-client.js';
import { createInstagramClient } from './instagram.js';
import { createRouter } from './router.js';
import { safeError } from './log-safety.js';
import { createMemorySessionStore, createSupabaseSessionStore } from './session-store.js';

const env = process.env;
const config = {
  appSecret: env.INSTAGRAM_APP_SECRET,
  verifyToken: env.INSTAGRAM_VERIFY_TOKEN,
  agentSecret: env.VITRINE_AGENT_SECRET,
};

// Falha fechada: sem o App Secret não dá para conferir que a mensagem veio do Meta.
for (const [name, value] of Object.entries({ INSTAGRAM_APP_SECRET: config.appSecret, INSTAGRAM_VERIFY_TOKEN: config.verifyToken, INSTAGRAM_ACCESS_TOKEN: env.INSTAGRAM_ACCESS_TOKEN })) {
  if (!value) { console.error(`${name} é obrigatório.`); process.exit(1); }
}
if (!config.agentSecret || config.agentSecret.length < 24) console.warn('VITRINE_AGENT_SECRET ausente ou curto (24+ caracteres): os agentes ficam indisponíveis.');

const supabase = env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY
  ? createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  : null;
if (!supabase) console.warn('Supabase não configurado: a escolha de agente fica só na memória e some ao reiniciar.');

const sessions = supabase ? createSupabaseSessionStore(supabase) : createMemorySessionStore();
const agents = createAgentsClient({
  urls: { agendamento: env.AGENT_SCHEDULING_URL, vendas: env.AGENT_SALES_URL },
  secret: config.agentSecret && config.agentSecret.length >= 24 ? config.agentSecret : null,
  // Chamada de um serviço do Render para outro dormindo não o acorda; o Supabase chama de fora (livro 5.5).
  wakeImpl: supabase
    ? async (agentId) => { const { error } = await supabase.rpc('wake_agent', { p_agent: agentId }); if (error) throw new Error(error.message); }
    : null,
  log: console,
});
for (const [id, url] of Object.entries({ agendamento: env.AGENT_SCHEDULING_URL, vendas: env.AGENT_SALES_URL })) {
  if (!url) console.warn(`URL do agente ${id} ausente: quem escolher esse agente recebe "indisponível".`);
}

const router = createRouter({ sessions, agents });
const instagram = createInstagramClient({ accessToken: env.INSTAGRAM_ACCESS_TOKEN, accountId: env.INSTAGRAM_ACCOUNT_ID || null });
if (!env.INSTAGRAM_ACCOUNT_ID) console.warn('INSTAGRAM_ACCOUNT_ID ausente: o envio usa o ID da primeira mensagem recebida, e o webhook não é assinado na partida.');
const port = Number(env.PORT || 3000);
createApp({ config, router, instagram }).listen(port, '0.0.0.0', async () => {
  console.log(`Vitrine do Instagram ouvindo na porta ${port}.`);
  if (!env.INSTAGRAM_ACCOUNT_ID) return;
  // Assinar de novo a cada partida é inofensivo e garante que o webhook de mensagens está ligado.
  try {
    await instagram.subscribe(['messages']);
    console.log('Webhook de mensagens assinado para a conta do Instagram.');
  } catch (error) {
    console.error('Falha ao assinar o webhook de mensagens:', safeError(error));
  }
});
