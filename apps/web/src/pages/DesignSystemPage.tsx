import { Radio, RadioGroup } from "@ui-sdk/solid/radio";
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/solid/segmented-control";
import { createSignal, For } from "solid-js";
import { Cappy, type CappyHumor } from "../components/Cappy";
import { CappyLoading } from "../components/CappyLoading";
import { CheckIcon, FlameIcon, PlayIcon, ShieldCheckIcon, TrophyIcon } from "../components/Icons";
import { ThemeSwitch } from "../components/ThemeSwitch";

const COLORS = [
  { name: "Violeta Cappyo", token: "var(--cappy-violet)", usage: "Ação principal (CTA) e marca" },
  { name: "Azul Info", token: "var(--cappy-info)", usage: "Seleção, links e navegação ativa" },
  { name: "Esmeralda", token: "var(--cappy-success)", usage: "Acerto e conclusão" },
  { name: "Âmbar", token: "var(--cappy-warning-bright)", usage: "Sequência, desafios e combo" },
  { name: "Vermelho", token: "var(--cappy-danger)", usage: "Erro e ações destrutivas" },
  { name: "Rosa", token: "var(--cappy-secondary)", usage: "Vidas e módulo secundário" },
  { name: "Superfície", token: "var(--surface-subtle)", usage: "Fundos recuados e cartões" },
  { name: "Borda 2px", token: "var(--border-subtle)", usage: "Contorno universal sem sombra" },
] as const;

const MOODS: readonly CappyHumor[] = [
  "espiando",
  "acertou",
  "errou",
  "concluida",
  "dormindo",
  "duvida",
];

const DEMO_OPTIONS = [
  { id: "select", label: "SELECT * FROM livros;" },
  { id: "filter", label: "WHERE paginas > 200" },
  { id: "order", label: "ORDER BY titulo ASC" },
] as const;

const PATH_PUCK_SAMPLES = [
  {
    id: "current",
    label: "Atual",
    status: "current",
    kind: "lesson",
    tone: "theme-primary",
    icon: "play",
  },
  {
    id: "done",
    label: "Concluída",
    status: "completed",
    kind: "lesson",
    tone: "theme-primary",
    icon: "check",
  },
  {
    id: "upcoming",
    label: "Próxima",
    status: "upcoming",
    kind: "lesson",
    tone: "theme-primary",
    icon: "play",
  },
  {
    id: "challenge",
    label: "Desafio",
    status: "current",
    kind: "challenge",
    tone: "theme-warning",
    icon: "trophy",
  },
  {
    id: "checkpoint",
    label: "Marco",
    status: "current",
    kind: "checkpoint",
    tone: "theme-success",
    icon: "shield",
  },
  {
    id: "golden",
    label: "Ouro",
    status: "completed",
    kind: "challenge",
    tone: "theme-warning",
    icon: "trophy",
    golden: true,
  },
] as const;

export default function DesignSystemPage() {
  const [selectedTile, setSelectedTile] = createSignal("select");
  const [progressMode, setProgressMode] = createSignal<"padrao" | "combo">("padrao");

  return (
    <div class="mx-auto flex w-full max-w-[960px] flex-col gap-8 px-4 py-8 sm:py-10">
      <header class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 id="conteudo-principal" tabindex="-1" class="page-title">
            Design System do Cappyo
          </h1>
          <p class="mt-1 mb-0 text-base font-semibold text-(--ink-muted)">
            Gramática tátil binária, tema claro/escuro com <code>light-dark()</code>, controles
            acessíveis e expressões do Cappy.
          </p>
        </div>
        <ThemeSwitch />
      </header>

      <section class="cappy-card space-y-4">
        <div class="space-y-1">
          <h2 class="m-0 text-xl font-black text-(--ink-primary)">Tokens de cor</h2>
          <p class="m-0 text-sm font-semibold text-(--ink-muted)">
            Alterne o tema acima para inspecionar o mapeamento automático claro/escuro com contraste
            AA.
          </p>
        </div>
        <div class="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
          <For each={COLORS}>
            {(cor) => (
              <div class="space-y-1.5">
                <div
                  class="h-14 rounded-xl border-2 border-(--border-subtle)"
                  style={{ background: cor.token }}
                />
                <strong class="block text-sm font-extrabold text-(--ink-primary)">
                  {cor.name}
                </strong>
                <p class="m-0 text-xs font-bold text-(--ink-muted)">{cor.usage}</p>
              </div>
            )}
          </For>
        </div>
      </section>

      <section class="cappy-card space-y-3">
        <h2 class="m-0 text-xl font-black text-(--ink-primary)">Tipografia</h2>
        <p class="m-0 text-3xl font-black text-(--ink-primary)">Título — Nunito 900</p>
        <p class="m-0 text-base font-semibold text-(--ink-primary)">
          Texto — Nunito 600, 16px, legível e amigável.
        </p>
        <code class="inline-block rounded-xl border-2 border-[#37464f] bg-[#1e1e2e] px-3.5 py-2 font-mono text-sm text-[#cdd6f4]">
          SELECT nome FROM usuarios; — Fira Code / Monospace
        </code>
      </section>

      <section class="cappy-card space-y-4">
        <div class="space-y-1">
          <h2 class="m-0 text-xl font-black text-(--ink-primary)">Botões 3D (zero CLS)</h2>
          <p class="m-0 text-sm font-semibold text-(--ink-muted)">
            Superfícies pressionáveis têm borda inferior sólida de 4px que colapsa ao pressionar;
            botões desabilitados ficam planos.
          </p>
        </div>
        <div class="flex flex-wrap gap-3">
          <button type="button" class="btn-3d btn-3d-violet">
            Verificar
          </button>
          <button type="button" class="btn-3d btn-3d-success">
            Continuar
          </button>
          <button type="button" class="btn-3d btn-3d-danger">
            Excluir
          </button>
          <button type="button" class="btn-3d btn-3d-secondary">
            Secundário
          </button>
          <button type="button" class="btn-3d btn-3d-outline">
            Resetar
          </button>
          <button type="button" class="btn-3d btn-3d-violet" disabled>
            Desabilitado
          </button>
        </div>
        <div class="theme-primary flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-(--face) p-4 text-white">
          <span class="text-sm font-extrabold">
            Botão invertido usado em popovers de lição e banners temáticos
          </span>
          <button type="button" class="btn-3d btn-3d-inverted">
            Começar
          </button>
        </div>
      </section>

      <section class="cappy-card space-y-5">
        <div class="space-y-1">
          <h2 class="m-0 text-xl font-black text-(--ink-primary)">
            Controles táteis e progresso brilhante
          </h2>
          <p class="m-0 text-sm font-semibold text-(--ink-muted)">
            Componentes compostos com <code>@ui-sdk/solid</code> (teclado + ARIA nativos) e barra de
            16px com faixa especular e modo combo.
          </p>
        </div>

        <div class="space-y-2">
          <span class="block text-xs font-black tracking-wide text-(--ink-muted) uppercase">
            Cartões de seleção (RadioGroup)
          </span>
          <RadioGroup
            aria-label="Exemplo de alternativas táteis"
            value={selectedTile()}
            onValueChange={setSelectedTile}
            class="flex flex-col gap-2.5"
          >
            <For each={DEMO_OPTIONS}>
              {(option, index) => (
                <Radio value={option.id} class="cappy-mc-option">
                  <span class="cappy-key-badge" aria-hidden="true">
                    {index() + 1}
                  </span>
                  <span class="flex-1 font-mono text-sm font-bold text-(--ink-primary)">
                    {option.label}
                  </span>
                </Radio>
              )}
            </For>
          </RadioGroup>
        </div>

        <div class="space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <span class="text-xs font-black tracking-wide text-(--ink-muted) uppercase">
              Barra de progresso brilhante (16px)
            </span>
            <SegmentedControl
              aria-label="Modo da barra de progresso"
              value={progressMode()}
              onValueChange={(value) => {
                setProgressMode(value === "combo" ? "combo" : "padrao");
              }}
              class="cappy-segmented"
            >
              <SegmentedControlItem value="padrao" class="cappy-segmented-item">
                Padrão
              </SegmentedControlItem>
              <SegmentedControlItem value="combo" class="cappy-segmented-item">
                Combo 3x
              </SegmentedControlItem>
            </SegmentedControl>
          </div>
          <div class="flex items-center gap-3">
            <div class="cappy-glossy-track flex-1" aria-hidden="true">
              <div
                class={`cappy-glossy-fill ${progressMode() === "combo" ? "is-combo" : ""}`}
                style={{ width: progressMode() === "combo" ? "82%" : "58%" }}
              />
            </div>
            <span class="inline-flex items-center gap-1 text-xs font-black text-(--ink-muted)">
              <FlameIcon size={15} filled />
              {progressMode() === "combo" ? "3x combo" : "58%"}
            </span>
          </div>
        </div>
      </section>

      <section class="cappy-card space-y-4">
        <div class="space-y-1">
          <h2 class="m-0 text-xl font-black text-(--ink-primary)">
            Nós isométricos da trilha (70x65px)
          </h2>
          <p class="m-0 text-sm font-semibold text-(--ink-muted)">
            Pucks com dupla sombra 3D e ícones distintos para lições, desafios e marcos de módulo.
          </p>
        </div>
        <div class="flex flex-wrap items-end justify-around gap-6 py-4">
          <For each={PATH_PUCK_SAMPLES}>
            {(sample) => (
              <div class={`flex flex-col items-center gap-3 ${sample.tone}`}>
                <button
                  type="button"
                  data-node-status={sample.status}
                  data-node-kind={sample.kind}
                  aria-label={`Exemplo de nó ${sample.label}`}
                  class={`cappy-node-circle ${"golden" in sample && sample.golden ? "cappy-node-golden" : ""}`}
                >
                  {sample.icon === "trophy" ? (
                    <TrophyIcon size={24} />
                  ) : sample.icon === "shield" ? (
                    <ShieldCheckIcon size={24} />
                  ) : sample.icon === "check" ? (
                    <CheckIcon size={26} />
                  ) : (
                    <PlayIcon size={24} />
                  )}
                </button>
                <span class="text-xs font-extrabold text-(--ink-muted) uppercase">
                  {sample.label}
                </span>
              </div>
            )}
          </For>
        </div>
      </section>

      <section class="cappy-card space-y-5">
        <h2 class="m-0 text-xl font-black text-(--ink-primary)">Cappy e estado de carregamento</h2>
        <div class="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-6">
          <For each={MOODS}>
            {(mood) => (
              <div class="flex flex-col items-center gap-2 rounded-2xl border-2 border-(--border-subtle) bg-(--surface-subtle) p-4">
                <Cappy humor={mood} tamanho={96} />
                <span class="text-xs font-extrabold text-(--ink-muted) uppercase">{mood}</span>
              </div>
            )}
          </For>
        </div>
        <div class="rounded-2xl border-2 border-(--border-subtle) bg-(--surface-subtle)">
          <CappyLoading label="CARREGANDO..." />
        </div>
      </section>
    </div>
  );
}
