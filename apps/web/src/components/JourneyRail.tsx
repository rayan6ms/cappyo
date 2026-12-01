import { For } from "solid-js";
import { getTipOfTheDay, type LearnerStatsSummary } from "../lib/learnerStats";
import { FlameIcon, TargetIcon, ZapIcon } from "./Icons";

interface JourneyRailProps {
  stats: LearnerStatsSummary;
}

export function JourneyRail(props: JourneyRailProps) {
  const tip = getTipOfTheDay();

  const missions = () => [
    {
      title: `Ganhe ${String(props.stats.dailyGoal)} XP`,
      value: props.stats.dailyXp,
      total: props.stats.dailyGoal,
      icon: "zap" as const,
    },
    {
      title: "Faça 1 lição hoje",
      value: props.stats.completedLessonsToday > 0 ? 1 : 0,
      total: 1,
      icon: "target" as const,
    },
    {
      title: "Mantenha a sequência",
      value: props.stats.streak > 0 && props.stats.dailyXp > 0 ? 1 : 0,
      total: 1,
      icon: "flame" as const,
    },
  ];

  return (
    <aside class="cappy-journey-rail" aria-label="Seu dia">
      <section class="cappy-card">
        <div class="flex items-center gap-3">
          <FlameIcon size={34} filled class="shrink-0 text-(--cappy-streak-icon)" />
          <div>
            <strong class="block text-base font-extrabold text-(--ink-primary)">
              {props.stats.streak} {props.stats.streak === 1 ? "dia" : "dias"} seguidos
            </strong>
            <p class="mt-0.5 text-sm text-(--ink-muted)">
              {props.stats.dailyXp > 0
                ? "Você já estudou hoje."
                : "Faça uma lição para não perder a sequência."}
            </p>
          </div>
        </div>
      </section>

      <section class="cappy-card">
        <h2 class="mb-3 text-base font-extrabold text-(--ink-primary)">Missões do dia</h2>
        <ul class="m-0 flex list-none flex-col gap-3.5 p-0">
          <For each={missions()}>
            {(mission) => {
              const done = () => mission.value >= mission.total;
              const clamped = () => Math.min(mission.value, mission.total);
              const pct = () => Math.min(100, (mission.value / mission.total) * 100);
              return (
                <li class="grid grid-cols-[auto_1fr_auto] items-center gap-2.5">
                  <span class={done() ? "text-(--cappy-success)" : "text-(--cappy-level-icon)"}>
                    {mission.icon === "zap" ? (
                      <ZapIcon size={24} filled />
                    ) : mission.icon === "target" ? (
                      <TargetIcon size={24} />
                    ) : (
                      <FlameIcon size={24} />
                    )}
                  </span>
                  <div class="min-w-0">
                    <strong class="mb-1.5 block text-sm font-extrabold text-(--ink-primary)">
                      {mission.title}
                    </strong>
                    <div
                      class="cappy-glossy-track h-3"
                      role="progressbar"
                      aria-label={mission.title}
                      aria-valuenow={clamped()}
                      aria-valuemin={0}
                      aria-valuemax={mission.total}
                    >
                      <div
                        class="cappy-glossy-fill"
                        style={{
                          width: `${String(pct())}%`,
                          "--bar-color": done()
                            ? "var(--cappy-success)"
                            : "var(--cappy-warning-bright)",
                        }}
                      />
                    </div>
                  </div>
                  <span class="text-xs font-extrabold text-(--ink-muted)">
                    {clamped()}/{mission.total}
                  </span>
                </li>
              );
            }}
          </For>
        </ul>
      </section>

      <section class="cappy-card flex items-start gap-3">
        <picture class="w-16 shrink-0 select-none">
          <source srcset="/cappy/cappy-oculos.webp" type="image/webp" />
          <img
            src="/cappy/cappy-oculos.png"
            alt=""
            width="64"
            height="75"
            draggable={false}
            loading="lazy"
            decoding="async"
            class="block h-auto w-full"
          />
        </picture>
        <div class="min-w-0">
          <h2 class="mb-1 text-base font-extrabold text-(--ink-primary)">Dica do dia</h2>
          <p class="text-sm leading-relaxed text-(--ink-primary)">{tip.text}</p>
          <a
            href="/progresso"
            class="mt-2 inline-block text-sm font-extrabold text-(--cappy-info-ink) hover:underline"
          >
            Ver meu progresso
          </a>
        </div>
      </section>
    </aside>
  );
}
