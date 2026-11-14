// Com qual agente cada pessoa está falando: tabela vitrine_sessions no Supabase do vendas.
// Sem Supabase (testes e desenvolvimento), fica em memória e some ao reiniciar.

export const MODES = Object.freeze(['menu', 'agendamento', 'vendas', 'contato']);

export function createMemorySessionStore() {
  const data = new Map();
  return {
    async get(userId) { return data.get(userId) || { mode: 'menu' }; },
    async set(userId, mode) {
      if (!MODES.includes(mode)) throw new Error(`Modo desconhecido: ${mode}`);
      data.set(userId, { mode });
    },
  };
}

export function createSupabaseSessionStore(supabase) {
  return {
    async get(userId) {
      const { data, error } = await supabase.from('vitrine_sessions').select('mode').eq('channel_user_id', userId).maybeSingle();
      if (error) throw error;
      return data && MODES.includes(data.mode) ? { mode: data.mode } : { mode: 'menu' };
    },
    async set(userId, mode) {
      if (!MODES.includes(mode)) throw new Error(`Modo desconhecido: ${mode}`);
      const { error } = await supabase.from('vitrine_sessions').upsert({ channel_user_id: userId, mode, updated_at: new Date().toISOString() });
      if (error) throw error;
    },
  };
}
