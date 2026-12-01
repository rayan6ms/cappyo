import { Show } from "solid-js";
import { Cappy } from "./Cappy";
import { ZapIcon } from "./Icons";

interface LessonCelebrationCardProps {
  title: string;
  courseId: string;
  totalActivities: number;
  accuracyPercentage: number;
  xpEarned: number;
  correctCount: number;
  mistakes: number;
  nextLessonHref: string | undefined;
  onReview: () => void;
}

export default function LessonCelebrationCard(props: LessonCelebrationCardProps) {
  return (
    <section
      data-testid="lesson-complete-banner"
      class="mx-auto my-auto flex w-full max-w-[560px] flex-col items-center gap-6 rounded-3xl border-2 border-(--cappy-success-bright) bg-(--surface-card) p-6 text-center sm:p-8"
    >
      <Cappy humor="concluida" tamanho={180} />

      <div class="space-y-1.5">
        <h1
          id="conteudo-principal"
          tabindex="-1"
          class="m-0 text-3xl font-black text-(--ink-primary)"
        >
          Lição concluída!
        </h1>
        <p class="m-0 text-sm font-semibold text-(--ink-muted)">
          Você concluiu todas as {props.totalActivities} atividades de{" "}
          <strong class="text-(--ink-primary)">{props.title}</strong>.
        </p>
      </div>

      <div class="grid w-full grid-cols-2 gap-3 sm:grid-cols-4">
        <div class="flex flex-col items-center gap-1 rounded-2xl border-2 border-(--border-subtle) bg-(--surface-subtle) p-3">
          <span class="text-xl font-black text-(--cappy-info-ink)">
            {props.accuracyPercentage}%
          </span>
          <span class="text-[11px] font-extrabold tracking-wide text-(--ink-muted) uppercase">
            Precisão
          </span>
        </div>
        <div class="flex flex-col items-center gap-1 rounded-2xl border-2 border-(--border-subtle) bg-(--surface-subtle) p-3">
          <span class="inline-flex items-center gap-1 text-xl font-black text-(--cappy-violet)">
            <ZapIcon size={18} filled />
            {props.xpEarned}
          </span>
          <span class="text-[11px] font-extrabold tracking-wide text-(--ink-muted) uppercase">
            XP ganhos
          </span>
        </div>
        <div class="flex flex-col items-center gap-1 rounded-2xl border-2 border-(--border-subtle) bg-(--surface-subtle) p-3">
          <span class="text-xl font-black text-(--cappy-success)">{props.correctCount}</span>
          <span class="text-[11px] font-extrabold tracking-wide text-(--ink-muted) uppercase">
            Acertos
          </span>
        </div>
        <div class="flex flex-col items-center gap-1 rounded-2xl border-2 border-(--border-subtle) bg-(--surface-subtle) p-3">
          <span class="text-xl font-black text-(--cappy-danger)">{props.mistakes}</span>
          <span class="text-[11px] font-extrabold tracking-wide text-(--ink-muted) uppercase">
            Erros
          </span>
        </div>
      </div>

      <div class="flex w-full flex-col gap-3 sm:flex-row sm:justify-center">
        <Show when={props.nextLessonHref}>
          {(href) => (
            <a href={href()} data-testid="complete-next-lesson-link" class="btn-3d btn-3d-violet">
              Continuar
            </a>
          )}
        </Show>
        <a href={`/cursos/${props.courseId}`} class="btn-3d btn-3d-outline">
          Ver trilha
        </a>
      </div>

      <button
        type="button"
        onClick={() => {
          props.onReview();
        }}
        class="text-xs font-extrabold text-(--cappy-info-ink) underline underline-offset-4 hover:text-(--ink-primary)"
      >
        Revisar atividades desta lição
      </button>
    </section>
  );
}
