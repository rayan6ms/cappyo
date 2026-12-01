export function NotFoundPage() {
  return (
    <section class="mx-auto flex w-full max-w-[520px] flex-col items-center gap-4 px-4 py-16 text-center">
      <picture class="w-32 select-none">
        <source srcset="/cappy/cappy-duvida.webp" type="image/webp" />
        <img
          src="/cappy/cappy-duvida.png"
          alt=""
          width="130"
          height="145"
          draggable={false}
          decoding="async"
          class="block h-auto w-full"
        />
      </picture>
      <h1 id="conteudo-principal" tabindex="-1" class="page-title">
        Página não encontrada
      </h1>
      <p class="m-0 text-base font-semibold text-(--ink-muted)">
        O endereço informado não corresponde a uma rota disponível no Cappyo.
      </p>
      <div class="pt-2">
        <a href="/" class="btn-3d btn-3d-violet">
          Ir para o início
        </a>
      </div>
    </section>
  );
}
