interface CappyLoadingProps {
  label?: string;
  humor?: "dormindo" | "duvida";
  fullHeight?: boolean;
}

const LOADING_ART = {
  dormindo: {
    webp: "/cappy/cappy-dormindo.webp",
    png: "/cappy/cappy-dormindo.png",
    width: 140,
    height: 86,
  },
  duvida: {
    webp: "/cappy/cappy-duvida.webp",
    png: "/cappy/cappy-duvida.png",
    width: 120,
    height: 115,
  },
} as const;

export function CappyLoading(props: CappyLoadingProps) {
  const art = () => LOADING_ART[props.humor ?? "dormindo"];

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      class={`flex flex-col items-center justify-center gap-3 px-4 py-12 text-center ${
        props.fullHeight ? "min-h-[55dvh]" : ""
      }`}
    >
      <picture class="cappy-loading-mascot select-none" aria-hidden="true">
        <source srcset={art().webp} type="image/webp" />
        <img
          src={art().png}
          alt=""
          width={art().width}
          height={art().height}
          draggable={false}
          decoding="async"
          class="block h-auto w-full"
        />
      </picture>
      <p class="m-0 text-xs font-black tracking-[0.14em] text-(--ink-muted) uppercase">
        {props.label ?? "CARREGANDO..."}
      </p>
    </div>
  );
}
