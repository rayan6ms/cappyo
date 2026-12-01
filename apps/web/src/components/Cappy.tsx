import { createEffect, Show } from "solid-js";

export type CappyHumor = "acertou" | "errou" | "concluida" | "dormindo" | "espiando" | "duvida";

interface CappyProps {
  humor: CappyHumor;
  tamanho?: number;
  class?: string;
  borda?: boolean;
  priority?: boolean;
}

const IMAGENS: Record<
  CappyHumor,
  { src: string; webp: string; largura: number; width: number; height: number }
> = {
  acertou: {
    src: "/cappy/cappy-comemorando.png",
    webp: "/cappy/cappy-comemorando.webp",
    largura: 0.72,
    width: 240,
    height: 222,
  },
  errou: {
    src: "/cappy/cappy-chorando.png",
    webp: "/cappy/cappy-chorando.webp",
    largura: 0.72,
    width: 222,
    height: 230,
  },
  concluida: {
    src: "/cappy/cappy-formado.png",
    webp: "/cappy/cappy-formado.webp",
    largura: 0.6,
    width: 181,
    height: 230,
  },
  dormindo: {
    src: "/cappy/cappy-dormindo.png",
    webp: "/cappy/cappy-dormindo.webp",
    largura: 0.88,
    width: 240,
    height: 148,
  },
  espiando: {
    src: "/cappy/cappy-espiando.png",
    webp: "/cappy/cappy-espiando.webp",
    largura: 0.86,
    width: 240,
    height: 167,
  },
  duvida: {
    src: "/cappy/cappy-duvida.png",
    webp: "/cappy/cappy-duvida.webp",
    largura: 0.74,
    width: 240,
    height: 230,
  },
};

function rnd(a: number, b: number): number {
  return a + Math.random() * (b - a);
}

interface Palco {
  ator: HTMLElement;
  sombra: HTMLElement;
  fx: HTMLElement;
  raios: HTMLElement | null;
  palpebras: HTMLElement[];
  escala: number;
  timers: number[];
  animacoes: Animation[];
}

function anima(
  p: Palco,
  el: Element | null,
  k: Keyframe[],
  o: KeyframeAnimationOptions,
): Animation | undefined {
  if (!el || typeof el.animate !== "function") {
    return undefined;
  }
  const a = el.animate(k, o);
  p.animacoes.push(a);
  return a;
}

function particula(
  p: Palco,
  texto: string,
  css: Partial<CSSStyleDeclaration>,
  k: Keyframe[],
  o: KeyframeAnimationOptions,
): void {
  const el = document.createElement("span");
  el.className = "cappy-particula";
  el.textContent = texto;
  Object.assign(el.style, css);
  p.fx.appendChild(el);
  const anim = anima(p, el, k, o);
  if (anim) {
    anim.onfinish = () => {
      el.remove();
    };
  } else {
    el.remove();
  }
}

function depois(p: Palco, ms: number, fn: () => void): void {
  p.timers.push(window.setTimeout(fn, ms));
}

const CENAS: Record<CappyHumor, (p: Palco) => void> = {
  acertou(p) {
    const s = p.escala;
    const t = { duration: 1100, easing: "cubic-bezier(.3,.7,.4,1)" };

    anima(
      p,
      p.ator,
      [
        { transform: "translateY(0) scale(1,1)" },
        { transform: "translateY(0) scale(1.14,.82)", offset: 0.18 },
        {
          transform: `translateY(${String(-70 * s)}px) scale(.9,1.12) rotate(-3deg)`,
          offset: 0.45,
        },
        { transform: "translateY(0) scale(1.16,.84)", offset: 0.66 },
        { transform: `translateY(${String(-14 * s)}px) scale(.97,1.04) rotate(2deg)`, offset: 0.8 },
        { transform: "translateY(0) scale(1.04,.97)", offset: 0.92 },
        { transform: "translateY(0) scale(1,1)" },
      ],
      t,
    );
    anima(
      p,
      p.sombra,
      [
        { transform: "scaleX(1)", opacity: 1 },
        { transform: "scaleX(1.15)", offset: 0.18 },
        { transform: "scaleX(.55)", opacity: 0.5, offset: 0.45 },
        { transform: "scaleX(1.15)", opacity: 1, offset: 0.66 },
        { transform: "scaleX(1)" },
      ],
      t,
    );
    depois(p, 430, () => {
      const cores = ["#facc15", "#7c3aed", "#22c55e", "#f97316", "#ec4899", "#38bdf8"];
      for (let i = 0; i < 26; i++) {
        const ang = rnd(-Math.PI * 0.95, -Math.PI * 0.05);
        const v = rnd(70, 150) * s;
        const x = Math.cos(ang) * v;
        const y = Math.sin(ang) * v;

        particula(
          p,
          "",
          {
            width: `${String(rnd(6, 10) * s)}px`,
            height: `${String(rnd(10, 16) * s)}px`,
            background: cores[i % cores.length] ?? "#7c3aed",
            borderRadius: "2px",
            marginTop: `${String(-30 * s)}px`,
          },
          [
            { transform: "translate(0,0) rotate(0)", opacity: 1 },
            {
              transform: `translate(${String(x)}px,${String(y)}px) rotate(${String(rnd(180, 540))}deg)`,
              opacity: 1,
              offset: 0.55,
            },
            {
              transform: `translate(${String(x * 1.25)}px,${String(y + 120 * s)}px) rotate(${String(rnd(540, 900))}deg)`,
              opacity: 0,
            },
          ],
          { duration: rnd(1200, 1700), easing: "cubic-bezier(.2,.8,.4,1)" },
        );
      }
    });
  },

  errou(p) {
    const s = p.escala;
    anima(
      p,
      p.ator,
      [
        { transform: "translateX(0) scale(1,1)" },
        { transform: "translateX(0) scale(.96,1.03)", offset: 0.12 },
        { transform: `translateX(${String(-10 * s)}px) rotate(-4deg)`, offset: 0.26 },
        { transform: `translateX(${String(9 * s)}px) rotate(3deg)`, offset: 0.4 },
        { transform: `translateX(${String(-7 * s)}px) rotate(-2deg)`, offset: 0.54 },
        { transform: `translateX(${String(5 * s)}px) rotate(1deg)`, offset: 0.68 },
        { transform: "translateX(0) scale(1.02,.98)", offset: 0.85 },
        { transform: "translateX(0) scale(1,1)" },
      ],
      { duration: 900, easing: "ease-in-out" },
    );
    for (let i = 0; i < 6; i++) {
      const lado = i % 2 ? 1 : -1;
      depois(p, 250 + i * 160, () => {
        particula(
          p,
          "",
          {
            width: `${String(9 * s)}px`,
            height: `${String(13 * s)}px`,
            background: "#38bdf8",
            borderRadius: "50% 50% 50% 50% / 60% 60% 40% 40%",
            marginLeft: `${String((lado * 34 - 4) * s)}px`,
            marginTop: `${String(6 * s)}px`,
          },
          [
            { transform: "translate(0,0) scale(.4)", opacity: 0 },
            { transform: "translate(0,4px) scale(1)", opacity: 1, offset: 0.2 },
            {
              transform: `translate(${String(lado * 10 * s)}px,${String(70 * s)}px) scale(.8)`,
              opacity: 0,
            },
          ],
          { duration: 900, easing: "cubic-bezier(.5,0,.9,.6)" },
        );
      });
    }
  },

  concluida(p) {
    const s = p.escala;
    anima(
      p,
      p.raios,
      [
        { transform: "scale(0) rotate(0)", opacity: 0 },
        { transform: "scale(1.1) rotate(60deg)", opacity: 1, offset: 0.35 },
        { transform: "scale(1) rotate(200deg)", opacity: 1 },
      ],
      { duration: 3000, easing: "ease-out", fill: "forwards" },
    );
    anima(
      p,
      p.ator,
      [
        { transform: "scale(0) rotate(-200deg)", opacity: 0 },
        { transform: "scale(1.18) rotate(8deg)", opacity: 1, offset: 0.55 },
        { transform: "scale(.94) rotate(-3deg)", offset: 0.75 },
        { transform: "scale(1.03) rotate(1deg)", offset: 0.88 },
        { transform: "scale(1) rotate(0)" },
      ],
      { duration: 1000, easing: "cubic-bezier(.2,.9,.3,1)", fill: "both" },
    );
    anima(
      p,
      p.sombra,
      [
        { transform: "scaleX(0)" },
        { transform: "scaleX(1.1)", offset: 0.6 },
        { transform: "scaleX(1)" },
      ],
      { duration: 1000 },
    );
    depois(p, 450, () => {
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2;
        const r = rnd(85, 110) * s;
        particula(
          p,
          "★",
          {
            color: i % 2 ? "#facc15" : "#a78bfa",
            fontSize: `${String(rnd(16, 26) * s)}px`,
            marginLeft: `${String(-8 * s)}px`,
            marginTop: `${String(-30 * s)}px`,
          },
          [
            { transform: "translate(0,0) scale(0)", opacity: 0 },
            {
              transform: `translate(${String(Math.cos(ang) * r)}px,${String(Math.sin(ang) * r)}px) scale(1.2) rotate(90deg)`,
              opacity: 1,
              offset: 0.6,
            },
            {
              transform: `translate(${String(Math.cos(ang) * r * 1.1)}px,${String(Math.sin(ang) * r * 1.1)}px) scale(0) rotate(180deg)`,
              opacity: 0,
            },
          ],
          { duration: 1200, easing: "ease-out" },
        );
      }
    });
  },

  dormindo(p) {
    const s = p.escala;
    const respira = { duration: 3200, iterations: Number.POSITIVE_INFINITY, easing: "ease-in-out" };
    anima(
      p,
      p.ator,
      [
        { transform: "scale(1,1)" },
        { transform: "scale(1.025,.965) translateY(2px)" },
        { transform: "scale(1,1)" },
      ],
      respira,
    );
    anima(
      p,
      p.sombra,
      [{ transform: "scaleX(1)" }, { transform: "scaleX(1.05)" }, { transform: "scaleX(1)" }],
      respira,
    );
    const z = () => {
      particula(
        p,
        "z",
        {
          color: "#7c3aed",
          fontWeight: "900",
          fontSize: `${String(rnd(16, 26) * s)}px`,
          marginLeft: `${String(40 * s)}px`,
          marginTop: `${String(-40 * s)}px`,
          textShadow: "0 2px 0 #3b0764",
        },
        [
          { transform: "translate(0,0) scale(.5)", opacity: 0 },
          {
            transform: `translate(${String(rnd(8, 18) * s)}px,${String(-30 * s)}px) scale(1) rotate(-8deg)`,
            opacity: 1,
            offset: 0.3,
          },
          {
            transform: `translate(${String(rnd(28, 48) * s)}px,${String(-95 * s)}px) scale(1.25) rotate(10deg)`,
            opacity: 0,
          },
        ],
        { duration: 2600, easing: "ease-out" },
      );
    };
    z();
    p.timers.push(window.setInterval(z, 1100));
  },

  espiando(p) {
    anima(
      p,
      p.ator,
      [
        { transform: "translateY(105%)" },
        { transform: "translateY(105%)", offset: 0.1 },
        { transform: "translateY(4%)", offset: 0.32 },
        { transform: "translateY(9%)", offset: 0.4 },
        { transform: "translateY(6%) rotate(-6deg)", offset: 0.55 },
        { transform: "translateY(6%) rotate(6deg)", offset: 0.72 },
        { transform: "translateY(6%) rotate(0)", offset: 0.85 },
        { transform: "translateY(6%)" },
      ],
      { duration: 2800, easing: "cubic-bezier(.3,.8,.4,1)", fill: "both" },
    );
    const piscar = () => {
      for (const el of p.palpebras) {
        anima(
          p,
          el,
          [
            { transform: "scaleY(0)" },
            { transform: "scaleY(1.05)", offset: 0.45 },
            { transform: "scaleY(1.05)", offset: 0.55 },
            { transform: "scaleY(0)" },
          ],
          { duration: 220, easing: "ease-in-out" },
        );
      }
    };
    depois(p, 2950, piscar);
    depois(p, 3300, piscar);
    depois(p, 3300, () => {
      p.timers.push(window.setInterval(piscar, 3500));
    });
  },

  duvida(p) {
    const ciclo = { duration: 2800, iterations: Number.POSITIVE_INFINITY, easing: "ease-in-out" };
    anima(
      p,
      p.ator,
      [
        { transform: "rotate(0deg) translateY(0)" },
        { transform: "rotate(-5deg) translateY(-3px)", offset: 0.35 },
        { transform: "rotate(4deg) translateY(-2px)", offset: 0.7 },
        { transform: "rotate(0deg) translateY(0)" },
      ],
      ciclo,
    );
    anima(
      p,
      p.sombra,
      [
        { transform: "scaleX(1)" },
        { transform: "scaleX(.92)", offset: 0.5 },
        { transform: "scaleX(1)" },
      ],
      ciclo,
    );
  },
};

export function Cappy(props: CappyProps) {
  let palcoRef: HTMLDivElement | undefined;
  const tamanho = () => props.tamanho ?? 220;
  const img = () => IMAGENS[props.humor];

  createEffect(
    () => ({ humor: props.humor, size: tamanho() }),
    ({ humor, size }) => {
      const raiz = palcoRef;
      if (!raiz || typeof window === "undefined") {
        return undefined;
      }
      if (
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        return undefined;
      }

      const ator = raiz.querySelector<HTMLElement>(".cappy-ator");
      const sombra = raiz.querySelector<HTMLElement>(".cappy-sombra");
      const fx = raiz.querySelector<HTMLElement>(".cappy-fx");
      if (!ator || !sombra || !fx) {
        return undefined;
      }

      const palco: Palco = {
        ator,
        sombra,
        fx,
        raios: raiz.querySelector<HTMLElement>(".cappy-raios"),
        palpebras: Array.from(raiz.querySelectorAll<HTMLElement>(".cappy-palpebra")),
        escala: size / 220,
        timers: [],
        animacoes: [],
      };

      CENAS[humor](palco);

      return () => {
        for (const t of palco.timers) {
          clearTimeout(t);
          clearInterval(t);
        }
        for (const a of palco.animacoes) {
          a.cancel();
        }
        palco.fx.replaceChildren();
      };
    },
  );

  return (
    <div
      ref={(el) => {
        palcoRef = el;
      }}
      class={`cappy-palco ${props.humor === "espiando" ? "cappy-palco-espiando" : ""} ${props.class ?? ""}`}
      style={{
        width: `${String(tamanho())}px`,
        height: `${String(Math.round(tamanho() * 0.95))}px`,
      }}
      aria-hidden="true"
    >
      <Show when={props.humor === "concluida"}>
        <div class="cappy-raios" />
      </Show>
      <div class="cappy-sombra" />
      <div class="cappy-ator" style={{ width: `${String(img().largura * 100)}%` }}>
        <picture>
          <source srcset={img().webp} type="image/webp" />
          <img
            src={img().src}
            alt=""
            width={img().width}
            height={img().height}
            draggable={false}
            decoding="async"
            loading={props.priority ? "eager" : "lazy"}
          />
        </picture>
        <Show when={props.humor === "espiando"}>
          <span class="cappy-palpebra cappy-palpebra-esquerda" />
          <span class="cappy-palpebra cappy-palpebra-direita" />
        </Show>
      </div>
      <Show when={props.humor === "espiando" && (props.borda ?? true)}>
        <div class="cappy-borda" />
      </Show>
      <div class="cappy-fx" />
    </div>
  );
}
