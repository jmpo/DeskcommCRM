"use client";

import { createContext, useContext } from "react";

/**
 * A PRÉVIA do início, no painel de quem administra (`/admin/inicio`): são as telas de
 * verdade, então cada uma que fala sozinha com o servidor pergunta aqui se deve calar.
 * O resto (formulários, botões e links) a moldura barra antes de chegar à tela.
 */
const Previa = createContext<{ avancar: () => void } | null>(null);

export const PreviaDoInicio = Previa.Provider;

/** `null` = é o cliente de verdade. */
export function usePrevia() {
  return useContext(Previa);
}

/** Um QR que não abre nada: três marcas e um miolo, só para mostrar o lugar dele. */
export const QR_DE_EXEMPLO = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h21v21H0z"/>${[
    [0, 0],
    [14, 0],
    [0, 14],
  ]
    .map(([x, y]) => `<path d="M${x} ${y}h7v7h-7z"/><path fill="#fff" d="M${x! + 1} ${y! + 1}h5v5h-5z"/><path d="M${x! + 2} ${y! + 2}h3v3h-3z"/>`)
    .join("")}<path d="M8 1h2v2H8zM11 2h2v3h-2zM8 5h3v2H8zM1 8h3v2H1zM5 9h3v3H5zM9 8h4v2H9zM15 8h2v3h-2zM18 9h3v2h-3zM9 12h2v3H9zM12 11h3v2h-3zM16 13h2v2h-2zM19 13h2v3h-2zM8 17h3v3H8zM12 15h2v4h-2zM15 17h4v2h-4z"/></svg>`,
)}`;
