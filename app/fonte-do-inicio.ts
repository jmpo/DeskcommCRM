import localFont from "next/font/local";

/**
 * A letra das telas de INÍCIO (`components/inicio/`): a entrada pelo link do primeiro
 * acesso, os dois passos e a guia. É a mesma da página de venda, para quem acabou de se
 * cadastrar não sentir que caiu em outro lugar. Vem de `app/fonts/`; nada é baixado no build.
 */
export const fonteDoInicio = localFont({
  src: [
    { path: "./fonts/poppins-400-latin.woff2", weight: "400", style: "normal" },
    { path: "./fonts/poppins-500-latin.woff2", weight: "500", style: "normal" },
    { path: "./fonts/poppins-600-latin.woff2", weight: "600", style: "normal" },
  ],
  display: "swap",
  variable: "--fonte-do-inicio",
});
