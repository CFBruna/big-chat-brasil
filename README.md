# Big Chat Brasil

Aplicação fullstack para centralizar conversas entre empresas e clientes finais. O projeto combina frontend React, API Express, PostgreSQL, Redis/BullMQ, autenticação JWT, regras financeiras, fila de mensagens, observabilidade básica, documentação OpenAPI e testes automatizados.

## Funcionalidades

- Login por CPF/CNPJ de empresa cadastrada, com JWT assinado e expiração.
- Atalho de contas de demonstração para testes rápidos em ambiente local.
- Listagem de conversas isolada por empresa autenticada.
- Criação de novas conversas com clientes finais.
- Histórico de mensagens com custo, prioridade e status visual.
- Envio de mensagens SMS ou WhatsApp com prioridade normal ou urgente.
- Validação financeira antes do envio para planos pré-pagos e pós-pagos.
- Reset automático do consumo pós-pago na virada do mês, com registro no ledger financeiro.
- Extrato financeiro com recargas, débitos e mudanças de plano.
- PostgreSQL como fonte de verdade, com migrations e carga inicial de demonstração.
- Pool de conexões PostgreSQL para suportar requisições simultâneas sem compartilhar uma única conexão global.
- Transação atômica no envio de mensagens: débito/consumo, extrato, mensagem, conversa, outbox e resposta idempotente.
- Fila BullMQ/Redis com dispatch assíncrono, 3 tentativas, backoff exponencial e anti-starvation no domínio.
- Reconciliação no startup para mensagens pendentes ou em processamento.
- Outbox transacional para reduzir risco de perder publicação no Redis após commit no PostgreSQL.
- Idempotência em `POST /api/messages` via header `Idempotency-Key`, incluindo envio pelo frontend.
- Ciclo de status: `queued -> processing -> sent -> delivered -> read`, ou `failed` após falha final.
- Observabilidade com logs JSON, `x-request-id`, `/api/health`, `/api/ready` e `/api/metrics` em formato compatível com Prometheus.
- Atualização em tempo real via Server-Sent Events, com polling no frontend como fallback.
- Sugestão de resposta com Gemini quando `GEMINI_API_KEY` está configurada, fallback secundário OpenAI-compatible opcional e fallback local por templates.
- Dockerfile multi-stage e `docker-compose.yml` com `web`, `db` e `redis`.
- Contrato OpenAPI 3.0 em `openapi.yaml`.
- Testes automatizados cobrindo API, regras financeiras, autenticação, ownership, fila e componentes React.

## Stack

Versões principais usadas no lockfile atual:

| Tecnologia | Versão |
|---|---:|
| React | 19.2.7 |
| React DOM | 19.2.7 |
| Vite | 6.4.3 |
| TypeScript | 5.8.3 |
| Express | 4.22.2 |
| BullMQ | 5.79.1 |
| PostgreSQL client `pg` | 8.22.0 |
| Google GenAI SDK | 2.9.0 |
| Tailwind CSS | 4.3.1 |

Infraestrutura local:

- Node.js `>=22.12.0` no `package.json`.
- Imagem Docker `node:24-alpine`.
- PostgreSQL `15-alpine`.
- Redis `7-alpine`.

## Arquitetura

A lógica de negócio fica isolada em `src/domain`, separada da infraestrutura:

```txt
src/domain/
  billing.ts       # regras financeiras: custo por prioridade, débito pré/pós-pago
  billingCycle.ts  # período de cobrança mensal e reset de consumo pós-pago
  queue.ts         # seleção da próxima mensagem com anti-starvation
```

O backend fica separado por responsabilidade em `src/server`:

```txt
src/server/
  app.ts                 # rotas Express e contratos HTTP
  auth.ts                # JWT, autenticação de cliente e autenticação admin
  config.ts              # leitura de variáveis de ambiente
  db/migrations.ts       # schema PostgreSQL e dados de demonstração
  repositories/          # PostgresRepository e MemoryRepository para testes
  queue/messageQueue.ts  # BullMQ em runtime e fila em memória para testes
  events.ts              # Server-Sent Events por cliente
  ai.ts                  # Gemini, fallback secundário e fallback local
  observability.ts       # request id, logs JSON e métricas
```

O `server.ts` é o bootstrap da aplicação: carrega variáveis, cria repository, fila, eventos, app Express, assets Vite/static e inicia o worker.

## Decisões Técnicas

**Domínio separado da infraestrutura (`src/domain/`):** as regras de negócio — custo de mensagem, validação financeira, seleção anti-starvation — ficam em funções puras sem dependência de Express, PostgreSQL ou Redis. Isso permite testá-las em isolamento total e garante que a lógica não vaze para a camada de entrega.

**BullMQ/Redis em vez de fila em memória:** a fila fica fora do processo Node para aproximar o comportamento de produção — o worker processa jobs de forma assíncrona com 3 tentativas e backoff exponencial. O trade-off é a dependência de Redis; uma fila em memória seria suficiente para o desafio mas não demonstraria como a solução se comporta sob carga real.

**Anti-starvation no domínio, não no BullMQ:** todos os jobs têm a mesma prioridade no BullMQ (`priority: 3`); quem decide qual mensagem processar é `selectNextQueuedMessage` do domínio, com `MAX_URGENT_BURST = 3` e `NORMAL_STARVATION_MS = 5000`. Isso mantém a regra de priorização testável sem Redis.

**Transação atômica com `SELECT ... FOR UPDATE`:** o envio de mensagem executa em uma única transação PostgreSQL — verifica e bloqueia o cliente, debita, grava extrato, grava mensagem, atualiza conversa e grava outbox. O `FOR UPDATE` garante que dois requests simultâneos para o mesmo cliente não consigam debitar o mesmo saldo. Validado por teste de integração com dois repositórios/apps paralelos.

**Pool de conexões PostgreSQL:** o repositório PostgreSQL usa `pg.Pool`, não um `Client` único compartilhado. Operações simples usam o pool diretamente; operações transacionais obtêm uma conexão dedicada com `pool.connect()`, executam `BEGIN/COMMIT/ROLLBACK` na mesma conexão e liberam com `release()` em `finally`. Isso evita gargalo de conexão única e preserva o escopo correto das transações.

**Outbox pattern:** a transação grava uma linha em `bcb_queue_outbox` antes de publicar no Redis. Se o Redis estiver indisponível após o commit, a mensagem não se perde — a reconciliação no startup reenfileira os registros pendentes.

**Idempotência com hash de payload:** `POST /api/messages` aceita `Idempotency-Key`; o sistema grava um hash SHA-256 do payload junto com a chave. Replay com mesma chave e mesmo payload retorna a resposta original sem novo débito. Replay com chave igual e payload diferente retorna 409.

**Reset mensal atômico:** na virada do período de cobrança, o consumo pós-pago é zerado dentro da mesma transação que registra o débito da nova mensagem. Isso garante que o reset e a cobrança aconteçam atomicamente, sem janela de inconsistência.

**JWT em vez de token igual ao ID do cliente:** o token contém `sub`, `role`, `documentType`, `iat` e `exp`. Isso evita depender de IDs previsíveis e permite validar assinatura, expiração, cliente ativo e ownership em cada request.

**Login sem autocadastro:** documento não cadastrado retorna `404`. A criação de empresas fica em endpoint administrativo para evitar que uma tentativa de login altere o estado do sistema.

**Repository em memória nos testes:** mantém `npm test` rápido e hermético sem Docker. O teste de integração em `tests/integration/` cobre o PostgreSQL real com dois repositórios paralelos para validar o comportamento transacional.

**SSE com polling de apoio:** Server-Sent Events atende o fluxo servidor → cliente em tempo real; o polling mantém a interface funcional se a conexão de eventos cair.

**IA com fallback em camadas:** Gemini é tentado primeiro; se falhar, um endpoint secundário OpenAI-compatible pode ser configurado; sem serviço externo disponível, o fallback local escolhe uma resposta entre templates internos.

**messageType SMS/WhatsApp:** o canal é obrigatório no envio mas não altera o custo — o preço é definido pela prioridade (normal R$0,25, urgente R$0,50). O tipo afeta classificação, exibição e roteamento futuro, não a precificação.

## Como Rodar com Docker

```bash
docker compose up --build
```

Acesse:

```txt
http://localhost:3000
```

URLs úteis no ambiente local:

```txt
Frontend/API:        http://localhost:3000
Swagger UI:          http://localhost:3000/api/docs
Contrato OpenAPI:    http://localhost:3000/openapi.yaml
Health check:        http://localhost:3000/api/health
Readiness check:     http://localhost:3000/api/ready
Métricas Prometheus: http://localhost:3000/api/metrics
```

O Swagger UI usa o contrato mantido em `openapi.yaml`, servido pela aplicação em `/openapi.yaml`.

Se a porta `3000` já estiver em uso:

```bash
HOST_PORT=3001 docker compose up --build
```

Nesse caso, use a mesma porta escolhida para acessar as rotas:

```txt
Frontend/API:        http://localhost:3001
Swagger UI:          http://localhost:3001/api/docs
Contrato OpenAPI:    http://localhost:3001/openapi.yaml
Health check:        http://localhost:3001/api/health
Readiness check:     http://localhost:3001/api/ready
Métricas Prometheus: http://localhost:3001/api/metrics
```

O Compose sobe:

- `web`: aplicação Node/React.
- `db`: PostgreSQL 15 com healthcheck.
- `redis`: Redis 7 para BullMQ.

O `docker-compose.yml` inclui valores locais para `JWT_SECRET` e `ADMIN_TOKEN`. Em produção, esses valores devem ser substituídos por secrets reais.

## Como Rodar Localmente

Suba PostgreSQL e Redis e configure as variáveis:

```bash
npm install
export DATABASE_URL="postgresql://bcb_user:bcb_secure_password@localhost:5432/bcb_db"
export REDIS_URL="redis://localhost:6379"
export JWT_SECRET="troque-este-segredo"
export ADMIN_TOKEN="troque-este-token-admin"
# Opcional, para Gemini:
export GEMINI_API_KEY=""
# Opcional, para fallback secundário de IA:
export SECONDARY_AI_ENDPOINT=""
export SECONDARY_AI_API_KEY=""
export SECONDARY_AI_MODEL=""
npm run dev
```

## Scripts

```bash
npm run dev             # inicia servidor Express + Vite em desenvolvimento
npm run dev:frontend    # inicia apenas o Vite (frontend isolado)
npm run lint            # typecheck TypeScript sem emitir arquivos
npm test                # testes unitários e de API (sem Docker)
npm run test:coverage   # idem, com relatório de cobertura
npm run test:integration # testes de integração com PostgreSQL real (requer db)
npm run build           # build de produção: Vite + esbuild
npm start               # inicia o servidor compilado em dist/
```

## Contas de Demonstração

Em um banco novo, a aplicação cria dados de demonstração automaticamente.

| Conta | Documento | Plano | Cenário |
|---|---|---|---|
| Clínica Horizonte S/A | `12.345.678/0001-99` | Pré-pago | Atendimento de pacientes com saldo confortável |
| Bruna Silva Consultoria | `123.456.789-00` | Pós-pago | Operação de campanha com suporte urgente |
| João Pereira Serviços | `999.999.999-99` | Pré-pago | Saldo baixo para testar `402` |
| Logística Ponto Sul Ltda | `98.765.432/0001-11` | Pós-pago | Limite mensal quase atingido |
| Solaris Eventos Ltda | `11.111.111/0001-11` | Pré-pago | Login bloqueado por conta inativa |

## Cadastro Administrativo

Clientes novos são criados pelo endpoint administrativo:

```bash
curl -X POST http://localhost:3000/api/clients \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer bcb-local-admin-token-change-me" \
  -d '{
    "name": "Empresa Teste Brasil",
    "documentId": "11222333000181",
    "documentType": "CNPJ",
    "planType": "prepaid",
    "balance": 100,
    "active": true
  }'
```

Depois disso, o login pode ser feito com o documento cadastrado.

## Endpoints Principais

```txt
POST /api/auth
GET  /api/me
GET  /api/demo/clients
GET  /api/health
GET  /api/ready
GET  /api/metrics

GET  /api/clients
POST /api/clients

GET  /api/clients/:id
PUT  /api/clients/:id
GET  /api/clients/:id/balance
POST /api/clients/:id/recharge
POST /api/clients/:id/plan
GET  /api/clients/:id/transactions

GET  /api/conversations
POST /api/conversations
GET  /api/conversations/:convoId/messages

POST /api/messages
GET  /api/messages
GET  /api/messages/:id
GET  /api/messages/:id/status
GET  /api/queue/status
GET  /api/events

POST /api/ai/suggest
```

Endpoints de cliente exigem `Authorization: Bearer <JWT>`. Endpoints administrativos exigem `Authorization: Bearer <ADMIN_TOKEN>` ou `x-admin-token: <ADMIN_TOKEN>`.

`POST /api/messages` exige `messageType` com valor `sms` ou `whatsapp`. O custo permanece definido pela prioridade: `normal` custa R$0,25 e `urgent` custa R$0,50.

## Testes Automatizados

Os testes cobrem:

- autenticação JWT de cliente ativo;
- bloqueio de cliente inativo;
- ausência de autocadastro no login;
- token inválido;
- idempotência em envio de mensagem;
- endpoints de health/readiness/metrics;
- isolamento de conversas por empresa;
- bloqueio de acesso cruzado;
- débito pré-pago por prioridade;
- canal obrigatório SMS/WhatsApp;
- saldo insuficiente com `402`;
- limite mensal pós-pago;
- reset mensal pós-pago com transação `cycle_reset`;
- ausência de reset duplicado dentro do mesmo ciclo mensal;
- concorrência real no PostgreSQL garantindo um único reset/cobrança com `FOR UPDATE`;
- status, priorização da fila e anti-starvation;
- leitura e atualização administrativa de clientes;
- componentes React de login, financeiro e chat.
- validação de prioridade inválida no envio de mensagens;
- parsing estrito de valores monetários nas rotas administrativas.

Execute:

```bash
npm test
```

Testes de integração com PostgreSQL ficam em um comando separado para manter `npm test` rápido e hermético:

```bash
docker compose up -d db
DATABASE_URL="postgresql://bcb_user:bcb_secure_password@localhost:5432/bcb_db" npm run test:integration
```

## Revisão Final de Hardening

Antes da entrega, foi feita uma rodada final de revisão técnica para reduzir riscos que poderiam prejudicar a avaliação do desafio:

- IDs novos gerados com `crypto.randomUUID()` em vez de `Math.random()`.
- `priority` inválida em `POST /api/messages` retorna `400`, sem fallback silencioso para prioridade normal.
- Valores monetários passaram a usar parsing estrito, evitando aceitar entradas parcialmente numéricas como `10abc`.
- Logs HTTP registram `req.path` em vez da URL completa, evitando gravar tokens enviados por query string no SSE.
- Inicialização do repository saiu do middleware por request e ficou restrita ao bootstrap/test setup.
- Classes Tailwind inválidas foram removidas e dependência não utilizada foi retirada do projeto.
- PostgreSQL passou a usar `pg.Pool`, com conexão dedicada para cada transação.

## Limitações Conhecidas

- O envio de SMS/WhatsApp é simulado; o worker atualiza status internamente.
- As listagens ainda não têm paginação. O próximo passo seria paginação cursor-based em conversas, mensagens e transações.
- O `EventSource` recebe token por query string por limitação da API nativa do navegador. Os logs já evitam registrar a query string; em produção, eu trocaria por cookie `HttpOnly` ou ticket efêmero de curta duração.
- A autenticação é suficiente para o escopo do projeto, mas uma aplicação produtiva integraria gestão real de usuários, rotação de secrets, políticas de sessão e rate limiting por IP/cliente.
- O endpoint admin usa token administrativo simples; em produção, seria substituído por autorização com papéis, auditoria e segregação de permissões.
- O backend ainda concentra as rotas em `app.ts`. A próxima evolução seria extrair routers e services por domínio, mantendo `src/domain` como núcleo de regras puras.
- O frontend ainda concentra bastante estado no `ChatDashboard`. A próxima evolução seria extrair hooks como `useConversations`, `useMessages`, `useSSE` e `useFeedback`.
- Os testes de API usam repository em memória para velocidade; o teste de integração atual cobre PostgreSQL/concurrency, e uma esteira completa ainda adicionaria Redis/BullMQ em container e testes E2E.
- As métricas atuais são mantidas em memória por processo; em produção, seriam exportadas para Prometheus/Grafana com dashboards e alertas.
- A reconciliação do outbox ocorre no startup. Um ambiente produtivo adicionaria um dispatcher periódico ou processo dedicado para reduzir o tempo de recuperação quando o Redis volta após uma indisponibilidade.
- A tabela de idempotência ainda não possui política automática de expiração. Em produção, adicionaria limpeza por job ou TTL lógico para chaves antigas.
- O worker atual preserva a regra anti-starvation no domínio, mas uma escala horizontal maior pediria coordenação via Redis/PostgreSQL, por exemplo com seleção usando locks e `SKIP LOCKED`.
