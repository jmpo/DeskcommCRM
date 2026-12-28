"use client";

import { useEffect, useRef } from "react";

/** O recorte de cada pose no desenho original de 1500 × 1500: o rosto fica sempre nas mesmas coordenadas. */
const POSES = {
  acena: { x: 144, y: 264, w: 1336, h: 1049 },
  festeja: { x: 22, y: 267, w: 1453, h: 1046 },
  espia: { x: 166, y: 267, w: 1168, h: 847 },
} as const;

export type PoseDoMascote = keyof typeof POSES;

function Olho({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 640)`}>
      <g className="ini-olho">
        <ellipse rx="66" ry="80" fill="#0A1A12" />
        <ellipse cy="38" rx="44" ry="34" fill="#2F6B4B" opacity="0.55" />
        <circle cx="22" cy="-32" r="22" fill="#fff" />
        <circle cx="-20" cy="30" r="9" fill="#fff" opacity="0.75" />
      </g>
    </g>
  );
}

/**
 * O personagem da página de venda: um balão de conversa com fone de ouvido, porque é ele
 * quem responde. O corpo é uma imagem (`public/inicio/`); os olhos vão à parte, para
 * piscar e seguir de leve o ponteiro. É enfeite: some para leitor de tela.
 */
export function Mascote({ pose, className = "" }: { pose: PoseDoMascote; className?: string }) {
  const { x, y, w, h } = POSES[pose];
  const olhar = useRef<SVGGElement>(null);

  useEffect(() => {
    if (!window.matchMedia("(hover: hover) and (prefers-reduced-motion: no-preference)").matches) return;
    let quadro = 0;
    const seguir = (e: PointerEvent) => {
      cancelAnimationFrame(quadro);
      quadro = requestAnimationFrame(() => {
        const g = olhar.current;
        const caixa = g?.ownerSVGElement?.getBoundingClientRect();
        if (!g || !caixa) return;
        const dx = e.clientX - (caixa.left + caixa.width / 2);
        const dy = e.clientY - (caixa.top + caixa.height / 2);
        const distancia = Math.max(240, Math.hypot(dx, dy));
        g.style.transform = `translate(${((dx / distancia) * 24).toFixed(1)}px, ${((dy / distancia) * 18).toFixed(1)}px)`;
      });
    };
    window.addEventListener("pointermove", seguir, { passive: true });
    return () => {
      window.removeEventListener("pointermove", seguir);
      cancelAnimationFrame(quadro);
    };
  }, []);

  return (
    <div className={`ini-mascote ini-mascote-${pose} ${className}`} aria-hidden>
      <div className="ini-mascote-corpo">
        {/* eslint-disable-next-line @next/next/no-img-element -- arquivo nosso, já no tamanho certo: o otimizador só somaria uma ida ao servidor. */}
        <img src={`/inicio/${pose}.webp`} width={w} height={h} alt="" decoding="async" />
        <svg viewBox={`${x} ${y} ${w} ${h}`}>
          <g ref={olhar} className="ini-olhar">
            <Olho x={560} />
            <Olho x={900} />
          </g>
          <path d="M690 742q40 46 80 0" fill="none" stroke="#0A1A12" strokeWidth="16" strokeLinecap="round" />
        </svg>
      </div>
    </div>
  );
}
