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
export const QR_DE_EXEMPLO = "/inicio/qr-de-exemplo.svg";
