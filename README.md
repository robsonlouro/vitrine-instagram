# Vitrine no Instagram

Uma conta do Instagram que apresenta dois agentes de atendimento com IA e deixa a pessoa testar cada um no próprio Direct:

- 📅 **Agente de Agendamento** (`barbearia-chatbot`): marca, remarca e cancela horários.
- 🛒 **Agente de Vendas** (`pedidos-chatbot`): monta o pedido, calcula o total e envia para a equipe.
- 💬 **Falar conosco**: o bot para de responder e a mensagem fica na caixa de entrada da conta, para a equipe responder pessoalmente.

No Telegram não há vitrine: cada agente tem o próprio bot.

## Como funciona

1. A pessoa manda uma mensagem e recebe a apresentação com três botões rápidos. No Instagram do computador os botões não aparecem; por isso "1", "2" e "3" (ou "agendamento", "vendas", "contato") também valem.
2. Escolhido um agente, cada mensagem é repassada a ele (`POST <agente>/channels/instagram/messages`, com o cabeçalho `x-vitrine-secret`) e a resposta volta pelo Instagram, com o botão "Trocar agente" no fim.
3. "menu" ou "Trocar agente" voltam à apresentação.
4. Os agentes mandam avisos (ex.: "seu pedido saiu") por `POST /send`, com o mesmo segredo. O Instagram só entrega até 24 horas depois da última mensagem da pessoa.

A vitrine guarda só com qual agente cada pessoa está falando (tabela `vitrine_sessions`, no Supabase do agente de vendas). Cada agente guarda a própria conversa.

## Formato combinado com os agentes

Pedido da vitrine ao agente:

```json
{ "userId": "<IGSID>", "name": null, "text": "uma grande de calabresa", "payload": null, "messageId": "<mid>" }
```

Resposta do agente:

```json
{ "replies": [{ "text": "Resumo...", "buttons": [{ "title": "Confirmar pedido", "payload": "order:confirm:..." }] }] }
```

`payload` vem preenchido quando a pessoa toca num botão do agente. Títulos de botão: até 20 caracteres.

## Configuração

1. **Instagram:** conta profissional (Comercial ou Criador de conteúdo).
2. **Meta for Developers:** app com o caso de uso "Gerenciar mensagens e conteúdo no Instagram". Apps novos usam o **login unificado**: a conta do Instagram precisa estar no portfólio empresarial (Meta Business Suite → Contas → Contas do Instagram) e ter a função **Testador do Instagram** no app (aceita em Instagram → Configurações → Apps e sites → Convites do testador). Em Casos de uso → "API setup with Unified login" → "Gerar tokens de acesso", gere o token (de usuário do sistema, não expira) e anote o ID da conta. Copie também a chave secreta do app (Configurações do app → Básico).
3. **Webhook:** URL `https://<servico>/instagram/webhook`, o mesmo texto de `INSTAGRAM_VERIFY_TOKEN` no campo de verificação, e assinatura do campo `messages`. Com `INSTAGRAM_ACCOUNT_ID`, a vitrine também assina as mensagens da conta (`subscribed_apps`) a cada partida.
4. **Supabase** (`comercio-chatbot`): SQL Editor → **cole o conteúdo** de `supabase/schema.sql` e execute.
5. **Hospedagem:** Web Service Node, `npm install` e `npm start`, com as variáveis de `.env.example` como Environment Variables. `VITRINE_AGENT_SECRET` precisa ser igual nos dois agentes.

Enquanto o app do Meta estiver em modo de desenvolvimento, só contas com papel no app (testadores) conversam com o bot.

## Executar

```bash
npm install
cp .env.example .env
npm test
npm run dev
```

Documentação técnica: `docs/livro-tecnico-vitrine.md`. Para continuar com uma IA: `docs/prompt-de-continuidade.md`.
