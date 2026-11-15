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

- Código e 33 testes prontos: webhook com assinatura, menu com Agendamento, Vendas e Falar conosco, repasse aos agentes, `/send` para avisos.
- Tabela `vitrine_sessions` no Supabase `comercio-chatbot`.
- Meta: app "Vitrine Agentes" com login unificado (livro 5.2); conta @ia_paranegocio no portfólio e testadora; token gerado pela pessoa usuária. Serviço no Render (https://vitrine-instagram.onrender.com) e webhook configurado no Meta; campo `messages` assinado em 15/11; o Direct chega à vitrine e o menu responde (livro 5.4).
- Porta do agente de vendas pronta (pedidos-chatbot PR #9). A vitrine acorda o agente escolhido pelo Supabase (`wake_agent`, pg_net), porque chamada entre serviços do Render não acorda quem dorme, e tenta de novo por até 75 s (livros 5.4 e 5.5). Os dois agentes foram testados de ponta a ponta pelo Direct em 15/11 (livro 5.6).
