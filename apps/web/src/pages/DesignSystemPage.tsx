import { For } from "solid-js";
import { Cappy, type CappyHumor } from "../components/Cappy";

const COLORS = [
  { name: "Violeta Cappyo", hex: "#7c3aed", usage: "Hero, trilha e ações principais" },
  { name: "Índigo", hex: "#4f46e5", usage: "Botões e links" },
  { name: "Secundária", hex: "#be185d", usage: "Módulo e vidas" },
  { name: "Sucesso", hex: "#0b7a5e", usage: "Resposta correta" },
  { name: "Erro", hex: "#dc2626", usage: "Resposta errada" },
  { name: "Alerta", hex: "#b45309", usage: "Avisos e metas" },
  { name: "Info", hex: "#1d6fb8", usage: "Dicas e módulos" },
  { name: "Texto", hex: "#0f172a", usage: "Texto principal" },
] as const;

const MOODS: readonly CappyHumor[] = ["espiando", "acertou", "errou", "concluida", "dormindo"];

export default function DesignSystemPage() {
  return (
    <div class="mx-auto flex w-full max-w-[960px] flex-col gap-8 px-4 py-8 sm:py-10">
      <header>
        <h1 id="conteudo-principal" tabindex="-1" class="page-title">
          Design System do Cappyo
        </h1>
        <p class="mt-1 mb-0 text-base font-semibold text-(--ink-muted)">
          Cores, tipografia, botões 3D e expressões animadas do mascote Cappy.
        </p>
      </header>

      <section class="cappy-card space-y-4">
        <h2 class="m-0 text-xl font-black text-(--ink-primary)">Cores</h2>
        <div class="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
          <For each={COLORS}>
            {(cor) => (
              <div class="space-y-1.5">
                <div class="h-14 rounded-xl" style={{ background: cor.hex }} />
                <strong class="block text-sm font-extrabold text-(--ink-primary)">
                  {cor.name}
                </strong>
                <p class="m-0 text-xs font-bold text-(--ink-muted)">
                  {cor.hex} · {cor.usage}
                </p>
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
        <code class="inline-block rounded-xl bg-[#1e1e2e] px-3.5 py-2 font-mono text-sm text-[#cdd6f4]">
          SELECT nome FROM usuarios; — Fira Code / Monospace
        </code>
      </section>

      <section class="cappy-card space-y-4">
        <h2 class="m-0 text-xl font-black text-(--ink-primary)">Botões 3D</h2>
        <div class="flex flex-wrap gap-3">
          <button type="button" class="btn-3d btn-3d-violet">
            Violeta
          </button>
          <button type="button" class="btn-3d btn-3d-primary">
            Primário
          </button>
          <button type="button" class="btn-3d btn-3d-secondary">
            Secundário
          </button>
          <button type="button" class="btn-3d btn-3d-success">
            Sucesso
          </button>
          <button type="button" class="btn-3d btn-3d-danger">
            Perigo
          </button>
          <button type="button" class="btn-3d btn-3d-outline">
            Contorno
          </button>
          <button type="button" class="btn-3d btn-3d-primary" disabled>
            Desabilitado
          </button>
        </div>
      </section>

      <section class="cappy-card space-y-4">
        <h2 class="m-0 text-xl font-black text-(--ink-primary)">Cappy</h2>
        <div class="grid grid-cols-2 gap-4 sm:grid-cols-5">
          <For each={MOODS}>
            {(mood) => (
              <div class="flex flex-col items-center gap-2 rounded-2xl border-2 border-(--border-subtle) bg-(--surface-canvas) p-4">
                <Cappy humor={mood} tamanho={110} />
                <span class="text-xs font-extrabold text-(--ink-muted) uppercase">{mood}</span>
              </div>
            )}
          </For>
        </div>
      </section>
    </div>
  );
}
