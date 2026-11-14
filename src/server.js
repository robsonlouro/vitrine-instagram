import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { createApp } from './app.js';
import { createAgentsClient } from './agents-client.js';
import { createInstagramClient } from './instagram.js';
import { createRouter } from './router.js';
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
});
for (const [id, url] of Object.entries({ agendamento: env.AGENT_SCHEDULING_URL, vendas: env.AGENT_SALES_URL })) {
  if (!url) console.warn(`URL do agente ${id} ausente: quem escolher esse agente recebe "indisponível".`);
}

const router = createRouter({ sessions, agents });
const instagram = createInstagramClient({ accessToken: env.INSTAGRAM_ACCESS_TOKEN });
const port = Number(env.PORT || 3000);
createApp({ config, router, instagram }).listen(port, '0.0.0.0', () => console.log(`Vitrine do Instagram ouvindo na porta ${port}.`));
