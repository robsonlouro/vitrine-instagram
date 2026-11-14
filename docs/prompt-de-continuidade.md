# Prompt de continuidade — vitrine no Instagram

Use este texto para retomar o projeto com uma IA.

## Contexto

- Repositório privado `robsonlouro/vitrine-instagram`: serviço Node 22+ que recebe as mensagens de uma conta do Instagram e repassa ao agente escolhido.
- Agentes: `robsonlouro/barbearia-chatbot` (Agente de Agendamento) e `robsonlouro/pedidos-chatbot` (Agente de Vendas). No Telegram, cada agente tem o próprio bot, sem vitrine.
- Leia `docs/livro-tecnico-vitrine.md` antes de mudar código.

## Regras de trabalho

- Nunca fazer commit direto no `main` (exceto o commit inicial do repositório): PRs pequenos; quem faz o merge é a pessoa usuária.
- Atualizar sempre este prompt e o livro técnico.
- Não revelar nem gravar segredos; a pessoa usuária cria o app no Meta, gera o token e coloca as chaves na hospedagem.

## Estado — 14/11/2026

- Código e 25 testes prontos: webhook com assinatura, menu com Agendamento, Vendas e Falar conosco, repasse aos agentes, `/send` para avisos.
- Tabela `vitrine_sessions` no Supabase `comercio-chatbot`.
- Pendente com a pessoa usuária: conta profissional do Instagram e app no Meta for Developers (token, chave secreta, webhook).
- Próximo no código: porta `POST /channels/instagram/messages` no agente de vendas (separar a conversa do código do Telegram), depois no de agendamento; serviço da vitrine na hospedagem.
