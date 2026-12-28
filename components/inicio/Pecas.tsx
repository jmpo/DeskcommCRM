/** As peças miúdas das telas de início: servem no servidor e no navegador. */

export function Seta() {
  return (
    <svg className="ini-seta" width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden>
      <path d="M3 9h11M9.5 4.5 14 9l-4.5 4.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function SetaDeVolta() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden>
      <path d="M11 4 6 9l5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Visto() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden>
      <path d="m3.5 9.5 3.5 3.5 7.5-8" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Um pedaço por passo, os cheios primeiro. O texto ao lado é quem conta para leitor de tela. */
export function Barra({ feitos, total }: { feitos: number; total: number }) {
  return (
    <div className="ini-barra" aria-hidden>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} data-feito={i < feitos} />
      ))}
    </div>
  );
}
