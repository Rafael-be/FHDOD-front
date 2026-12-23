# Integração com métricas e eventos do backend

Esta entrega requer a branch `feature/backend-metricas-sse` do backend, com as migrations `0023_submission_dropout`, `0024` e `0025` aplicadas pelo processo de implantação do backend. O frontend não executa migrations.

## Analytics

`GET /api/analytics/overview` usa `from`, `to`, `sectorId` ou `sectorIds` e `shiftName`. A seleção múltipla usa apenas setores retornados por `GET /api/sectors`; nenhuma seleção representa todos os setores autorizados. `consolidated` alimenta os totais, a satisfação e o NPS, e `sectors` alimenta a comparação. O frontend não agrega médias entre setores. `GET /api/analytics/dropouts` usa o mesmo filtro e mostra as linhas de setor, pergunta, versão e contagem. O backend não retorna texto nem denominador das perguntas nesse endpoint.

React Query compartilha requisições iguais, cancela consultas obsoletas via `AbortSignal` e evita a apresentação de dados de filtros anteriores. Os dados podem ser atualizados manualmente na tabela de desistências. O cache de trinta minutos permanece exclusivamente no backend.

## Avaliações públicas

`POST /api/public/submissions/:sessionId/close` recebe `{questionId,questionVersionId}` da pergunta visível ao reiniciar ou quando o contador chega a zero. O estado da pergunta fica dentro da instância da tentativa. O backend aceita a posição somente ao fechar uma sessão ainda válida; após a expiração, o fechamento retorna `SUBMISSION_EXPIRED` e a rotina de reconciliação do backend registra a última pergunta **respondida**, não necessariamente a pergunta exibida sem resposta. Para registrar esta última com garantia em timeouts, o contrato do backend precisaria aceitar a posição depois da expiração ou armazená-la antes dela. Não há heartbeat ou rastreamento de fechamento do navegador.

## TV Wall

`GET /api/public/tv-wall/events` envia `indicators` com o mesmo objeto de `GET /api/public/tv-wall` e `refresh-error` em falhas. `EventSource` mantém reconexão automática; cada conexão recebe um estado inicial. A conexão fecha no desmontar do componente. O endpoint HTTP é usado como contingência quando SSE falha ou `EventSource` não existe. A TV autenticada preserva os gráficos administrativos e invalida Analytics ao receber `indicators`.

A seleção de setores na TV autenticada vem de `GET /api/tv-wall/config` e é validada novamente pelo backend. A TV pública anônima mostra a visão geral. O backend não fornece publicamente a lista de setores autorizados para montar um seletor anônimo sem divulgar ou tentar IDs; um seletor público depende de um contrato adicional. Os indicadores disponíveis no SSE são somente taxa de conclusão, NPS e grupos NPS. Gráficos adicionais da TV autenticada continuam usando Analytics.

## Ouvidoria

`GET /api/ombudsman/notifications` recupera o contador individual e a preferência. `POST /api/ombudsman/notifications/seen` marca a visualização ao entrar na área. `PUT /api/ombudsman/notifications/preferences` altera os toasts e mantém o contador. `GET /api/ombudsman/notifications/events` usa cookie autenticado em `EventSource` e envia `notification` com tipos `ombudsman.recovery`, `ombudsman.new` e `ombudsman.updated`. Na reconexão, a diferença positiva entre o estado recebido e o último contador é anunciada em um único toast; o primeiro estado não gera toast. Mudanças de chamados recarregam a lista administrativa. `refresh-error` aciona uma nova consulta ao estado.

## Publicação compartilhada

A ação de publicar abre um modal. Mudanças de texto em perguntas globais, compartilhadas e NPS globais, identificadas pelo catálogo da API, recebem um aviso de propagação. A lista de setores vinculados é mostrada somente quando a API a fornece. Salvar rascunho não abre o modal. Após confirmação do backend, o formulário e o catálogo são recarregados. Conflitos de revisão usam os erros retornados pela API.
