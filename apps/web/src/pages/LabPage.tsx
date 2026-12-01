import { createSignal, For, lazy, Loading, onCleanup, Show } from "solid-js";
import { DatabaseIcon, PlayIcon, RotateCcwIcon } from "../components/Icons";
import { SqlResultTable } from "../components/SqlResultTable";
import { createSqlJsRunner } from "../runners/sqljsRunner";
import type { PracticeRunner, RunnerResult } from "../runners/types";

const CodeEditor = lazy(() => import("../components/CodeEditor"));

interface LabColumn {
  name: string;
  type: string;
  key?: "PK" | "FK";
}

interface LabTable {
  name: string;
  description: string;
  columns: LabColumn[];
}

interface LabDatabase {
  id: string;
  name: string;
  description: string;
  seedSql: string;
  tables: LabTable[];
  examples: Array<{ label: string; sql: string }>;
}

const SAMPLE_DATABASES: readonly LabDatabase[] = [
  {
    id: "loja",
    name: "Loja",
    description: "Clientes, produtos e pedidos de uma loja online.",
    seedSql: `
CREATE TABLE clientes (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  email TEXT,
  cidade TEXT NOT NULL,
  ativo INTEGER NOT NULL
);
INSERT INTO clientes (id, nome, email, cidade, ativo) VALUES
  (1, 'Ana Souza', 'ana@email.com', 'Curitiba', 1),
  (2, 'Bruno Lima', 'bruno@email.com', 'São Paulo', 1),
  (3, 'Carla Dias', 'carla@email.com', 'Curitiba', 0),
  (4, 'Diego Alves', NULL, 'Santos', 1),
  (5, 'Elisa Rocha', 'elisa@email.com', 'São Paulo', 1);

CREATE TABLE produtos (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  categoria TEXT NOT NULL,
  preco REAL NOT NULL,
  estoque INTEGER NOT NULL
);
INSERT INTO produtos (id, nome, categoria, preco, estoque) VALUES
  (1, 'Caderno', 'Papelaria', 18.9, 40),
  (2, 'Caneta azul', 'Papelaria', 2.5, 200),
  (3, 'Mochila', 'Acessórios', 129.9, 8),
  (4, 'Fone de ouvido', 'Eletrônicos', 89.0, 0),
  (5, 'Garrafa térmica', 'Acessórios', 54.5, 15),
  (6, 'Mouse', 'Eletrônicos', 45.0, 22);

CREATE TABLE pedidos (
  id INTEGER PRIMARY KEY,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  produto_id INTEGER NOT NULL REFERENCES produtos(id),
  quantidade INTEGER NOT NULL,
  data TEXT NOT NULL
);
INSERT INTO pedidos (id, cliente_id, produto_id, quantidade, data) VALUES
  (1, 1, 1, 2, '2026-10-02'),
  (2, 1, 2, 10, '2026-10-02'),
  (3, 2, 3, 1, '2026-10-15'),
  (4, 4, 6, 1, '2026-11-01'),
  (5, 5, 5, 2, '2026-11-03'),
  (6, 2, 1, 3, '2026-11-10');
`,
    tables: [
      {
        name: "clientes",
        description: "Pessoas cadastradas na loja.",
        columns: [
          { name: "id", type: "INTEGER", key: "PK" },
          { name: "nome", type: "TEXT" },
          { name: "email", type: "TEXT" },
          { name: "cidade", type: "TEXT" },
          { name: "ativo", type: "INTEGER" },
        ],
      },
      {
        name: "produtos",
        description: "Itens à venda.",
        columns: [
          { name: "id", type: "INTEGER", key: "PK" },
          { name: "nome", type: "TEXT" },
          { name: "categoria", type: "TEXT" },
          { name: "preco", type: "REAL" },
          { name: "estoque", type: "INTEGER" },
        ],
      },
      {
        name: "pedidos",
        description: "Compras feitas pelos clientes.",
        columns: [
          { name: "id", type: "INTEGER", key: "PK" },
          { name: "cliente_id", type: "INTEGER", key: "FK" },
          { name: "produto_id", type: "INTEGER", key: "FK" },
          { name: "quantidade", type: "INTEGER" },
          { name: "data", type: "TEXT" },
        ],
      },
    ],
    examples: [
      { label: "Ver clientes", sql: "SELECT * FROM clientes;" },
      { label: "Filtrar", sql: "SELECT nome, cidade FROM clientes WHERE cidade = 'Curitiba';" },
      { label: "Ordenar", sql: "SELECT nome, preco FROM produtos ORDER BY preco DESC;" },
      {
        label: "JOIN",
        sql: "SELECT clientes.nome, produtos.nome AS produto, pedidos.quantidade\nFROM pedidos\nINNER JOIN clientes ON clientes.id = pedidos.cliente_id\nINNER JOIN produtos ON produtos.id = pedidos.produto_id;",
      },
    ],
  },
  {
    id: "biblioteca",
    name: "Biblioteca",
    description: "Livros, autores e empréstimos de uma biblioteca.",
    seedSql: `
CREATE TABLE autores (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  pais TEXT NOT NULL
);
INSERT INTO autores (id, nome, pais) VALUES
  (1, 'Machado de Assis', 'Brasil'),
  (2, 'Clarice Lispector', 'Brasil'),
  (3, 'George Orwell', 'Reino Unido'),
  (4, 'Ursula K. Le Guin', 'Estados Unidos');

CREATE TABLE livros (
  id INTEGER PRIMARY KEY,
  titulo TEXT NOT NULL,
  autor_id INTEGER NOT NULL REFERENCES autores(id),
  ano INTEGER NOT NULL,
  disponivel INTEGER NOT NULL
);
INSERT INTO livros (id, titulo, autor_id, ano, disponivel) VALUES
  (1, 'Dom Casmurro', 1, 1899, 1),
  (2, 'A Hora da Estrela', 2, 1977, 0),
  (3, '1984', 3, 1949, 1),
  (4, 'O Feiticeiro de Terramar', 4, 1968, 1);
`,
    tables: [
      {
        name: "autores",
        description: "Quem escreveu os livros.",
        columns: [
          { name: "id", type: "INTEGER", key: "PK" },
          { name: "nome", type: "TEXT" },
          { name: "pais", type: "TEXT" },
        ],
      },
      {
        name: "livros",
        description: "Acervo disponível.",
        columns: [
          { name: "id", type: "INTEGER", key: "PK" },
          { name: "titulo", type: "TEXT" },
          { name: "autor_id", type: "INTEGER", key: "FK" },
          { name: "ano", type: "INTEGER" },
          { name: "disponivel", type: "INTEGER" },
        ],
      },
    ],
    examples: [
      { label: "Ver livros", sql: "SELECT * FROM livros;" },
      { label: "Disponíveis", sql: "SELECT titulo, ano FROM livros WHERE disponivel = 1;" },
      {
        label: "Livros e autores",
        sql: "SELECT livros.titulo, autores.nome AS autor, livros.ano\nFROM livros\nINNER JOIN autores ON autores.id = livros.autor_id\nORDER BY livros.ano;",
      },
    ],
  },
  {
    id: "escola",
    name: "Escola",
    description: "Turmas, alunos e notas do semestre.",
    seedSql: `
CREATE TABLE turmas (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  turno TEXT NOT NULL
);
INSERT INTO turmas (id, nome, turno) VALUES
  (1, '1A', 'Manhã'),
  (2, '1B', 'Tarde');

CREATE TABLE alunos (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  idade INTEGER NOT NULL,
  turma_id INTEGER NOT NULL REFERENCES turmas(id)
);
INSERT INTO alunos (id, nome, idade, turma_id) VALUES
  (1, 'Lucas Pereira', 15, 1),
  (2, 'Marina Costa', 16, 1),
  (3, 'Pedro Santos', 15, 2),
  (4, 'Sofia Oliveira', 17, 2),
  (5, 'Tiago Mendes', 16, 1);

CREATE TABLE notas (
  id INTEGER PRIMARY KEY,
  aluno_id INTEGER NOT NULL REFERENCES alunos(id),
  disciplina TEXT NOT NULL,
  nota REAL NOT NULL
);
INSERT INTO notas (id, aluno_id, disciplina, nota) VALUES
  (1, 1, 'Matemática', 8.5),
  (2, 1, 'Português', 7.0),
  (3, 2, 'Matemática', 9.5),
  (4, 3, 'Matemática', 5.5),
  (5, 4, 'Português', 10.0),
  (6, 5, 'Matemática', 6.0);
`,
    tables: [
      {
        name: "turmas",
        description: "Turmas e turnos.",
        columns: [
          { name: "id", type: "INTEGER", key: "PK" },
          { name: "nome", type: "TEXT" },
          { name: "turno", type: "TEXT" },
        ],
      },
      {
        name: "alunos",
        description: "Estudantes matriculados.",
        columns: [
          { name: "id", type: "INTEGER", key: "PK" },
          { name: "nome", type: "TEXT" },
          { name: "idade", type: "INTEGER" },
          { name: "turma_id", type: "INTEGER", key: "FK" },
        ],
      },
      {
        name: "notas",
        description: "Avaliações por disciplina.",
        columns: [
          { name: "id", type: "INTEGER", key: "PK" },
          { name: "aluno_id", type: "INTEGER", key: "FK" },
          { name: "disciplina", type: "TEXT" },
          { name: "nota", type: "REAL" },
        ],
      },
    ],
    examples: [
      { label: "Ver alunos", sql: "SELECT * FROM alunos;" },
      { label: "BETWEEN", sql: "SELECT nome, idade FROM alunos WHERE idade BETWEEN 15 AND 16;" },
      {
        label: "Média por aluno",
        sql: "SELECT alunos.nome, ROUND(AVG(notas.nota), 2) AS media\nFROM alunos\nINNER JOIN notas ON notas.aluno_id = alunos.id\nGROUP BY alunos.id, alunos.nome\nORDER BY media DESC;",
      },
    ],
  },
];

export default function LabPage() {
  let runner: PracticeRunner | undefined;

  const [databaseId, setDatabaseId] = createSignal(SAMPLE_DATABASES[0]!.id);
  const currentDb = () =>
    SAMPLE_DATABASES.find((db) => db.id === databaseId()) ?? SAMPLE_DATABASES[0]!;

  const [code, setCode] = createSignal(SAMPLE_DATABASES[0]!.examples[0]!.sql);
  const [result, setResult] = createSignal<RunnerResult | undefined>();
  const [running, setRunning] = createSignal(false);
  const [notice, setNotice] = createSignal("");

  onCleanup(() => {
    runner?.dispose();
    runner = undefined;
  });

  function switchDatabase(id: string): void {
    const next = SAMPLE_DATABASES.find((db) => db.id === id) ?? SAMPLE_DATABASES[0]!;
    setDatabaseId(next.id);
    setCode(next.examples[0]?.sql ?? "");
    setResult(undefined);
    setNotice("");
  }

  function insertIdentifier(text: string): void {
    const current = code();
    const sep = current.length > 0 && !current.endsWith(" ") && !current.endsWith("\n") ? " " : "";
    setCode(`${current}${sep}${text}`);
  }

  async function handleExecute(): Promise<void> {
    if (running()) {
      return;
    }
    runner ??= createSqlJsRunner();
    setRunning(true);
    setNotice("");
    try {
      const db = currentDb();
      const outcome = await runner.run({
        kind: "code-writing",
        code: code(),
        sqlCheck: { fixtureId: db.id },
        fixtures: { [db.id]: db.seedSql },
        timeoutMs: 3000,
      });
      setResult(outcome);
    } finally {
      setRunning(false);
    }
  }

  function handleReset(): void {
    const db = currentDb();
    setCode(db.examples[0]?.sql ?? "");
    setResult(undefined);
    setNotice(`Banco "${db.name}" restaurado com os dados originais.`);
  }

  return (
    <div class="mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-4 py-8 sm:py-10">
      <header class="flex items-center gap-4">
        <picture class="w-20 shrink-0 select-none sm:w-24">
          <source srcset="/cappy/cappy-notebook.webp" type="image/webp" />
          <img
            src="/cappy/cappy-notebook.png"
            alt=""
            width="96"
            height="88"
            draggable={false}
            decoding="async"
            class="block h-auto w-full"
          />
        </picture>
        <div>
          <h1 id="conteudo-principal" tabindex="-1" class="page-title">
            Laboratório de SQL
          </h1>
          <p class="mt-1 mb-0 max-w-[60ch] text-base font-semibold text-(--ink-muted)">
            Escreva e execute qualquer consulta SQL direto no navegador, sem nota e sem vidas.
          </p>
        </div>
      </header>

      <div class="grid gap-3 sm:grid-cols-3" role="group" aria-label="Escolha o banco de dados">
        <For each={SAMPLE_DATABASES}>
          {(db) => {
            const active = () => db.id === databaseId();
            return (
              <button
                type="button"
                aria-pressed={active() ? "true" : "false"}
                onClick={() => {
                  switchDatabase(db.id);
                }}
                class={`flex flex-col gap-1 rounded-2xl border-2 p-4 text-start transition-all ${
                  active()
                    ? "border-(--cappy-violet) bg-(--cappy-primary-light) shadow-[0_4px_0_#7c3aed]"
                    : "border-(--border-subtle) bg-(--surface-card) shadow-[0_4px_0_#e2e8f0] hover:bg-(--surface-subtle)"
                }`}
              >
                <strong class="text-base font-black text-(--ink-primary)">{db.name}</strong>
                <span class="text-xs font-bold text-(--ink-muted)">{db.description}</span>
              </button>
            );
          }}
        </For>
      </div>

      <div class="grid items-start gap-5 lg:grid-cols-[290px_minmax(0,1fr)]">
        <aside class="flex flex-col gap-3">
          <h2 class="m-0 flex items-center gap-2 text-base font-black text-(--ink-primary)">
            <DatabaseIcon size={18} class="text-(--cappy-violet)" />
            Tabelas
          </h2>

          <For each={currentDb().tables}>
            {(table) => (
              <section class="rounded-2xl border-2 border-(--border-subtle) bg-(--surface-card) p-3.5">
                <div class="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      insertIdentifier(table.name);
                    }}
                    class="rounded-md bg-(--cappy-violet-light) px-2 py-0.5 font-mono text-sm font-extrabold text-(--cappy-violet-hover) hover:underline"
                    title={`Inserir tabela ${table.name}`}
                  >
                    {table.name}
                  </button>
                  <span class="text-xs font-bold text-(--ink-muted)">
                    {table.columns.length} colunas
                  </span>
                </div>
                <p class="mt-1 mb-2.5 text-xs font-semibold text-(--ink-muted)">
                  {table.description}
                </p>
                <ul class="m-0 flex list-none flex-wrap gap-1.5 p-0">
                  <For each={table.columns}>
                    {(col) => (
                      <li>
                        <button
                          type="button"
                          onClick={() => {
                            insertIdentifier(col.name);
                          }}
                          class="inline-flex min-h-7 items-center gap-1 rounded-lg border border-(--border-subtle) bg-(--surface-canvas) px-2 py-0.5 font-mono text-xs font-bold text-(--ink-primary) hover:border-(--cappy-violet)"
                          title={`Inserir coluna ${col.name} (${col.type})`}
                        >
                          <span>{col.name}</span>
                          <Show when={col.key}>
                            {(k) => (
                              <span class="rounded bg-(--cappy-primary-light) px-1 text-[10px] font-black text-(--cappy-primary-edge)">
                                {k()}
                              </span>
                            )}
                          </Show>
                        </button>
                      </li>
                    )}
                  </For>
                </ul>
              </section>
            )}
          </For>
        </aside>

        <section class="order-first flex min-w-0 flex-col gap-4 lg:order-none">
          <div class="flex flex-wrap items-center gap-2 text-xs font-extrabold text-(--ink-muted)">
            <span>Exemplos:</span>
            <For each={currentDb().examples}>
              {(example) => (
                <button
                  type="button"
                  onClick={() => {
                    setCode(example.sql);
                  }}
                  class="min-h-8 rounded-full border-2 border-(--border-dark) bg-(--surface-card) px-3 py-1 text-xs font-extrabold text-(--cappy-primary-strong) hover:border-(--cappy-primary-strong) hover:bg-(--cappy-primary-light)"
                >
                  {example.label}
                </button>
              )}
            </For>
          </div>

          <Loading
            fallback={
              <div
                role="status"
                class="rounded-2xl border-2 border-(--border-subtle) bg-(--surface-subtle) p-5 text-sm font-bold text-(--ink-muted)"
              >
                Carregando editor SQL…
              </div>
            }
          >
            <CodeEditor
              value={code()}
              language="sql"
              onChange={setCode}
              ariaLabel="Editor do laboratório SQL"
            />
          </Loading>

          <div class="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={running()}
              onClick={() => {
                void handleExecute();
              }}
              class="btn-3d btn-3d-violet"
            >
              <PlayIcon size={16} filled />
              {running() ? "Executando…" : "Executar SQL"}
            </button>

            <button
              type="button"
              disabled={running()}
              onClick={handleReset}
              class="btn-3d btn-3d-outline"
            >
              <RotateCcwIcon size={16} />
              Restaurar banco
            </button>
          </div>

          <Show when={notice()}>
            {(msg) => (
              <p role="status" class="m-0 text-sm font-extrabold text-(--cappy-success)">
                {msg()}
              </p>
            )}
          </Show>

          <Show
            when={result()}
            fallback={
              <div class="rounded-2xl border-2 border-dashed border-(--border-subtle) bg-(--surface-card) p-8 text-center text-sm font-bold text-(--ink-muted)">
                Clique em <strong>Executar SQL</strong> para ver o resultado da sua consulta aqui.
              </div>
            }
          >
            {(res) => (
              <Show
                when={res().ok}
                fallback={
                  <div
                    role="alert"
                    class="rounded-2xl border-2 border-(--status-error-border) bg-(--status-error-bg) p-4 text-(--status-error-ink)"
                  >
                    <p class="m-0 text-sm font-black">Erro ao executar consulta</p>
                    <p class="mt-1 mb-0 font-mono text-xs font-bold">
                      {res().error ?? "Verifique a sintaxe SQL e tente novamente."}
                    </p>
                  </div>
                }
              >
                <div class="space-y-3">
                  <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-(--border-subtle) bg-(--surface-card) px-4 py-2 text-xs font-extrabold text-(--ink-muted)">
                    <span class="text-(--cappy-success)">Consulta executada com sucesso</span>
                    <span>Tempo: {res().durationMs} ms</span>
                  </div>
                  <Show
                    when={res().table && res().table!.columns.length > 0}
                    fallback={
                      <p class="rounded-2xl border-2 border-(--border-subtle) bg-(--surface-card) p-5 text-center text-sm font-bold text-(--ink-muted)">
                        A consulta foi executada com sucesso, mas não retornou registros.
                      </p>
                    }
                  >
                    <SqlResultTable id="lab-sql-result" table={res().table!} />
                  </Show>
                </div>
              </Show>
            )}
          </Show>
        </section>
      </div>
    </div>
  );
}
