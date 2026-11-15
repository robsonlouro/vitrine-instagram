# Livro técnico — vitrine no Instagram

## 1. Objetivo

Uma conta do Instagram que "vende" os agentes de atendimento: apresenta o Agente de Agendamento e o Agente de Vendas, deixa a pessoa testar cada um no Direct e oferece contato com a equipe. No Telegram não há vitrine; cada agente tem o próprio bot.

## 2. Por que um serviço à parte

O Meta entrega as mensagens de uma conta do Instagram em um único webhook. Para dois agentes atenderem a mesma conta, alguém precisa receber tudo e repassar. A vitrine faz só isso: não conhece agenda, cardápio nem pedidos.

## 3. Módulos

| Arquivo | Papel |
|---|---|
| `src/menu.js` | Textos, botões e leitura dos comandos (botão, "menu", "1/2/3" e nomes digitados). Funções puras. |
| `src/router.js` | Decide a resposta de cada mensagem conforme o modo da pessoa: menu, agente ou contato. |
| `src/instagram.js` | Assinatura do Meta, verificação do webhook, leitura dos eventos e envio pelo Graph API (texto dividido em 1000 bytes, botões só na última parte). |
| `src/agents-client.js` | Chamada à porta interna dos agentes, com segredo e tempo limite de 25 s. |
| `src/session-store.js` | Modo de cada pessoa na tabela `vitrine_sessions` (ou em memória). |
| `src/app.js` | Servidor HTTP: webhook, `/send` para avisos dos agentes, reenvios barrados pelo ID da mensagem e fila por pessoa. |
| `src/log-safety.js` | Logs sem tokens do Meta nem do Telegram. |

## 4. Decisões

1. **Tabela própria** (`vitrine_sessions`) no Supabase do agente de vendas, a pedido da pessoa usuária: guarda só o modo de cada pessoa (`menu`, `agendamento`, `vendas`, `contato`).
2. **Nomes:** "Agente de Agendamento" e "Agente de Vendas" no texto; botões curtos ("📅 Agendamento", "🛒 Vendas", "💬 Falar conosco", "🔁 Trocar agente") porque o Instagram corta em 20 caracteres.
3. **Contato:** o bot responde uma vez e fica em silêncio; as mensagens seguintes aparecem na caixa de entrada da conta para a equipe responder pelo app do Instagram.
4. **Resposta imediata ao Meta:** o 200 sai antes de processar, porque o agente pode levar alguns segundos com a IA e o Meta reenvia mensagens lentas. O ID da mensagem (`mid`) barra o reenvio; uma fila por pessoa mantém a ordem das respostas.
5. **Botões no computador:** o Instagram não mostra botões rápidos no navegador, então números e nomes digitados também escolhem, mas só no menu (dentro de um agente, "2" é conversa).
6. **Falha fechada:** sem `INSTAGRAM_APP_SECRET`, `INSTAGRAM_VERIFY_TOKEN` e `INSTAGRAM_ACCESS_TOKEN` o servidor não sobe; mensagem sem assinatura válida recebe 401 e não é processada.
7. **Janela de 24 horas:** o Instagram só aceita mensagens até 24 horas depois da última mensagem da pessoa. `/send` devolve `fora_da_janela` quando o Meta recusa por isso.

## 5. Histórico

### 5.1 Criação (14/11/2026)

Projeto criado com webhook, menu, contato, repasse aos agentes e `/send`. 25 testes; dez proteções (assinatura, eco, reenvio, ordem, segredo do `/send`, silêncio no contato, números só no menu, payload desconhecido, botões na última parte, logs sem token) foram retiradas uma a uma, e cada retirada derrubou ao menos um teste. A porta `/channels/instagram/messages` dos agentes ainda não existe: é o próximo passo (agente de vendas, depois o de agendamento). Dados do Meta conferidos na documentação em 14/11/2026: até 13 botões rápidos, título até 20 caracteres, texto até 1000 bytes, botões indisponíveis no computador.

### 5.2 Login unificado do Meta (14/11/2026)

Ao configurar o app "Vitrine Agentes", o Meta informou que a configuração "API com login do Instagram" não está disponível para apps novos: eles usam o **login unificado** (Login do Facebook para Empresas), com token de usuário do sistema que não expira e as permissões `instagram_basic` e `instagram_manage_messages`. Relatos de outros desenvolvedores indicam que esse token funciona em `graph.facebook.com` e é recusado em `graph.instagram.com`.

- O envio passou para `graph.facebook.com/<versão>/<ID da conta>/messages`; servidor e versão são configuráveis (`INSTAGRAM_GRAPH_HOST`, `INSTAGRAM_GRAPH_VERSION`), porque a documentação desse fluxo ainda é incompleta e a primeira mensagem real vai confirmar.
- `INSTAGRAM_ACCOUNT_ID` informa a conta; sem ele, a vitrine usa o `entry.id` da primeira mensagem recebida.
- Na partida, com o ID configurado, a vitrine chama `POST /<ID>/subscribed_apps?subscribed_fields=messages`, para o Meta entregar as mensagens da conta ao webhook; falha só vai para o log.
- Configuração feita no Meta: conta @ia_paranegocio no portfólio "Automatize com IA", função Testador do Instagram no app (convite aceito em Apps e sites) e token gerado pela pessoa usuária.

27 testes.

### 5.3 No ar e primeiro teste sem resposta (14/11/2026)

- Serviço `vitrine-instagram` no Render (projeto "MVP Comércio"), em https://vitrine-instagram.onrender.com. Na partida, a assinatura do webhook na conta funcionou ("Webhook de mensagens assinado").
- Webhook configurado pela pessoa usuária no painel do Meta. Uma mensagem no Direct não teve resposta, e o log não mostrava nada: a vitrine recusava assinatura errada em silêncio e não registrava as chamadas recebidas, então não dava para saber se o Meta tinha chamado.
- **Agora o log mostra:** "Webhook recebido" com o tipo e as contagens (nunca o texto), e "Webhook recusado" quando a assinatura não confere, indicando conferir `INSTAGRAM_APP_SECRET`.
- No mesmo log: `VITRINE_AGENT_SECRET ausente ou curto`. Sem ele, o menu aparece, mas os agentes respondem "indisponível".

### 5.4 Webhook ligado e agentes dormindo (15/11/2026)

- **Causa do teste sem resposta (5.3):** os campos do webhook no painel do Meta estavam todos desativados. A URL e o token tinham sido salvos, mas nenhum campo estava assinado. Com `messages` assinado, às 10:02 o "oi" chegou e o menu foi enviado.
- **Agentes "indisponíveis":** às 10:04 o Agente de Vendas respondeu 502. Era o Render acordando o serviço gratuito, que leva até ~50 s. Às 10:05 o Agente de Agendamento respondeu 429; ele ainda não tem a porta do Instagram.
- **Correção:** ao escolher um agente no menu, a vitrine já faz uma chamada para acordá-lo. Se o agente responder 502/503/504, a conexão falhar ou o tempo esgotar, a vitrine tenta de novo a cada 4 s, por até 75 s no total, e na primeira nova tentativa avisa "Só um instante, estou chamando o Agente de...". Erro definitivo (401, 429, 500) não repete. Uma nova tentativa depois de tempo esgotado não duplica o pedido: o agente barra o mesmo ID de mensagem.

### 5.5 Agente dormindo não acordava com chamada da vitrine (15/11/2026)

A pessoa usuária pediu que o Claude agisse sozinho até o Instagram funcionar, documentando tudo.

- **Diagnóstico:** com o PR #3 no ar, às 10:34 o Agente de Vendas respondeu 502 em todas as novas tentativas por 75 s, e o log do `pedidos-chatbot` não mostrou nenhuma partida. Às 10:42, uma chamada vinda de fora do Render acordou o mesmo serviço em 22 s, e logo depois a mensagem "Olá?" do Direct foi respondida pela Pizzaria Bella. Conclusão: no plano gratuito, a chamada de um serviço do Render para outro que está dormindo recebe 502 na hora e não o acorda. A chamada de fora acorda.
- **Correção:** a função `public.wake_agent(p_agent)` no Supabase `comercio-chatbot` (`supabase/wake-agents.sql`) usa a extensão `pg_net` para chamar o endereço do agente a partir do Supabase, ou seja, de fora do Render. Só os endereços da tabela `vitrine_agent_urls` podem ser chamados, e só o `service_role` executa a função. A vitrine chama `wake_agent` quando a pessoa escolhe um agente no menu e na primeira falha de uma mensagem, e continua tentando por até 75 s.
- **Aplicado pelo Claude** no SQL Editor em 15/11. No teste, `wake_agent('vendas')` e `wake_agent('agendamento')` devolveram 200 em `net._http_response`, e um nome desconhecido devolveu NULL.
- **Trocar o endereço de um agente:** mudar `AGENT_*_URL` no Render **e** a linha em `vitrine_agent_urls`.

### 5.6 Os dois agentes funcionando pelo Direct (15/11/2026)

- **Vendas:** pedido #3 feito pela pessoa usuária, por volta das 10:45, pela vitrine (livro do `pedidos-chatbot`, 6.11).
- **Agendamento:** a porta do Instagram entrou no `barbearia-chatbot` (PR #23). O banco de produção da barbearia precisou aceitar sessão sem ID do Telegram (livro da barbearia, 11.57). Às 11:05, um corte foi marcado, listado e cancelado pelo Direct.
- **Configuração final:** os três serviços no Render têm `VITRINE_AGENT_SECRET` com o mesmo valor. A vitrine tem `AGENT_SALES_URL=https://pedidos-chatbot.onrender.com` e `AGENT_SCHEDULING_URL=https://barbearia-chatbot-ce56.onrender.com`, iguais à tabela `vitrine_agent_urls`. No Meta, o webhook está com o campo `messages` assinado.

### 5.7 Aviso de status não chegava ao cliente do Instagram (15/11/2026)

- **Sintoma:** `/status 3 preparo` respondeu "Não consegui avisar o cliente". O log do `pedidos-chatbot` dizia `VITRINE_URL ou VITRINE_AGENT_SECRET não configurados`: faltava `VITRINE_URL` no Render. O Claude acrescentou a variável (`https://vitrine-instagram.onrender.com`; é só um endereço, não é segredo).
- **Problema seguinte, evitado:** o aviso vai do `pedidos-chatbot` para a vitrine, de um serviço do Render para outro. Com a vitrine dormindo, ele levaria 502 e não a acordaria (5.5). Agora o agente de vendas pede `wake_agent('vitrine')` ao Supabase e repete o envio por até 75 s. O 502 da própria vitrine, quando o Instagram recusa o envio, vem com JSON `{ error }` e não é repetido.
- **Supabase:** a tabela `vitrine_agent_urls` ganhou a linha `vitrine`. O Claude aplicou a mudança no `comercio-chatbot` em 15/11 e testou: as três linhas devolveram número de pedido do `pg_net`.
