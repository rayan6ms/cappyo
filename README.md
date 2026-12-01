# Cappyo

Plataforma web aberta para aprender programação em português brasileiro (`pt-BR`) com lições curtas, exemplos resolvidos, feedback imediato e progresso retomável — projetada para **Cloudflare Free ($0)** com prática completa no navegador mesmo sem conta ou quando as APIs estiverem indisponíveis.

## Trilhas disponíveis

| Curso                            | Módulos | Lições |                      Exercícios | Ambiente no navegador                                             |
| -------------------------------- | ------: | -----: | ------------------------------: | ----------------------------------------------------------------- |
| **JavaScript do zero à prática** |       5 |     29 | 116 (+1 checkpoint no servidor) | `quickjs-emscripten` em Web Worker (sob demanda)                  |
| **SQL do zero à prática**        |       5 |     29 |                             116 | `sql.js` / SQLite WASM em Web Worker (sob demanda)                |
| **HTML do zero à prática**       |       5 |     29 |                             116 | Prévia isolada em origem separada + validação DOM                 |
| **CSS do zero à prática**        |       5 |     29 |                             116 | Prévia isolada + avaliação de estilo computado e layout           |
| **Python do zero à prática**     |       5 |     29 |                             116 | Pyodide `314.0.8` (Python 3.14.2) em Web Worker na origem isolada |

## Arquitetura

- **Web (`apps/web`)**: Solid 2 (`@solidjs/web`), Solid Router 2 (`createRouter`), Vite 8, Tailwind CSS v4, Vercel UI SDK (`@ui-sdk/solid`), CodeMirror 6 (carregado sob demanda por linguagem) e IndexedDB (`idb`, separando rascunhos de convidado e de conta).
- **Build de conteúdo (`packages/content-build`)**: Valibot + Shiki + Marked validando e gerando `catalog.json`, 145 lições versionadas e fixtures públicos separados dos pacotes privados de correção (`.generated/private-grading/`).
- **Playground isolado (`apps/playground`)**: Worker Cloudflare em origem separada com CSP restritiva por rota (`connect-src 'none'` na prévia HTML/CSS; `script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'` no Web Worker do Pyodide; `/api/*` bloqueado).
- **Gateway público e identidade (`apps/gateway`)**: Workers Static Assets (`run_worker_first: ["/api/*"]`), Better Auth + Google OAuth com D1 `IDENTITY_DB` (`db/identity/`), emissão de JWT HS256 de 5 minutos, limite de corpo de 64 KiB antes do D1 e Cron Trigger para retomada de exclusão de conta.
- **API privada em Rust (`workers/api`)**: Axum + `workers-rs` + `utoipa` (OpenAPI 3.1 em `openapi/cappyo-api.openapi.json`) com D1 `LEARNING_DB` (`db/learning/`), acessível apenas via service binding `API_SERVICE`.

## Pré-requisitos

- **Bun** `1.4.5`
- **Node.js** `>= 22.12.0` (usado pelo Wrangler CLI, Playwright e Lighthouse CI)
- **Rust** estável com target `wasm32-unknown-unknown`, `worker-build` (`0.9.0`), `cargo-nextest` e `cargo-audit`
- **Chromium** (via Playwright ou navegador do sistema) para E2E e Lighthouse CI

## Instalação e desenvolvimento local

```sh
bun install --frozen-lockfile
bun run build
```

Principais comandos na raiz do repositório:

| Comando                                | Descrição                                                                                                             |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `bun run dev`                          | Inicia o frontend Solid + Vite localmente                                                                             |
| `bun run dev:playground`               | Inicia o Worker da prévia isolada em `http://127.0.0.1:8791`                                                          |
| `bun run dev:stack`                    | Inicia o gateway público + API privada em Rust via Wrangler                                                           |
| `bun run d1:migrate:local`             | Aplica as migrações locais de `IDENTITY_DB` e `LEARNING_DB`                                                           |
| `bun run build`                        | Compila conteúdo, playground isolado e bundle web de produção                                                         |
| `bun run verify`                       | Formatação (`oxfmt`), lint (`oxlint --type-aware`), tipos (`bun check`), conteúdo, OpenAPI, `knip` e testes unitários |
| `bun run types:fast`                   | Verificação rápida de tipos via `tsrs --fast`                                                                         |
| `bun run test:e2e`                     | Suite Playwright + axe contra Wrangler local (app + playground isolado)                                               |
| `bun run test:routing`                 | Testes multi-Worker de roteamento, D1, Better Auth, JWT, sync e exclusão                                              |
| `bun run check:performance`            | Auditoria móvel de desempenho e acessibilidade via Lighthouse CI                                                      |
| `bun run check:budget`                 | Mede limites do Cloudflare Free (arquivos estáticos, bundle inicial, WASM e dry-run dos 3 Workers)                    |
| `bun run audit` / `bun run audit:rust` | Auditorias de segurança das dependências JS/TS e Rust                                                                 |

## Deploy no Cloudflare Free

Consulte [`.env.example`](.env.example) e [`docs/stack-decisions.md`](docs/stack-decisions.md) para os segredos necessários antes do deploy em produção (`D-006` e `D-007`):

1. Provisione os bancos D1 separados (`IDENTITY_DB` e `LEARNING_DB`) e aplique `bun run d1:migrate:remote`.
2. Configure os segredos via `wrangler secret put` em `workers/api` (`API_TOKEN_SIGNING_SECRET`) e `apps/gateway` (`BETTER_AUTH_SECRET`, `API_TOKEN_SIGNING_SECRET`, `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`).
3. Publique o Worker privado (`bun run deploy:api`), o playground isolado em subdomínio dedicado (`bun run deploy:playground`) e o gateway + assets (`VITE_PLAYGROUND_ORIGIN=https://<subdominio-playground> bun run deploy:gateway`).

## Licença e atribuição

Este projeto é distribuído sob a licença **MIT** ([`LICENSE`](LICENSE)).

O Cappyo nasceu originalmente como um Recurso Educacional Aberto (REA) desenvolvido na disciplina Certificadora de Competência Comum da Universidade Tecnológica Federal do Paraná (UTFPR) por:

- Caelayne Aparecida Ribeiro Soares, Iandê de Freitas Richalski, João Vitor de Oliveira Pinho, Luiz Felipe Fernandes Ramos e Pedro Lucas Sales Larini.
