/**
 * O primeiro e-mail de quem ganhou a conta sem escolher uma senha: comprou pelo
 * site (`lib/cobranca/compra-direta.ts`) ou pediu o teste num formulário de fora
 * (`POST /api/v1/tenants/provision` com `access_email`). O molde "redefinir
 * senha" do GoTrue diria "você pediu para trocar a senha" a quem nunca teve uma.
 */
import { NEUTROS_DE_SAIDA, type MarcaDeSaida } from "@/lib/branding/saida";
import { formatadorDeData } from "@/lib/cobranca/fuso";
import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";

import { botaoDeEmail, estruturaDeEmail } from "./estrutura";
import { preencher } from "./texto";

/** Por que a pessoa recebe o e-mail. `teste.ate` = até quando ela usa sem pagar; `null` = a conta não está em teste. */
export type MotivoDoAcesso = { tipo: "compra" } | { tipo: "teste"; ate: Date | null; fuso: string | null };

const escapar = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function frase(motivo: MotivoDoAcesso): string {
  if (motivo.tipo === "compra") return "Recebemos sua assinatura e sua conta no {marca} já existe. Crie sua senha para entrar e conectar seu WhatsApp.";
  if (motivo.ate === null) return "Sua conta no {marca} já existe. Crie sua senha para entrar e conectar seu WhatsApp.";
  return "Seu teste grátis no {marca} vai até {data}, sem cartão. Crie sua senha para entrar e conectar seu WhatsApp.";
}

export function montarEmailDeCriarSenha(o: { link: string; marca: MarcaDeSaida; idioma: Idioma; motivo: MotivoDoAcesso }): {
  subject: string;
  html: string;
  text: string;
} {
  const ate = o.motivo.tipo === "teste" ? o.motivo.ate : null;
  const data =
    o.motivo.tipo === "teste" && ate ? formatadorDeData(o.idioma, o.motivo.fuso, { day: "numeric", month: "long" }).format(ate) : "";
  const t = (texto: string) => preencher(traduzir(texto, o.idioma), { marca: o.marca.nome, data });
  const subject = t("Sua conta no {marca} está pronta: crie sua senha");
  const corpo = t(frase(o.motivo));
  const validade = t("O link vale por tempo limitado. Se ele expirar, use “Esqueci minha senha” na tela de entrada, com este mesmo e-mail.");
  const html = estruturaDeEmail(
    o.marca,
    `    <h1 style="font-size:22px;line-height:1.3;margin:0 0 16px;color:${NEUTROS_DE_SAIDA.texto}">${escapar(t("Sua conta está pronta"))}</h1>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.5">${escapar(corpo)}</p>
    ${botaoDeEmail(o.marca, t("Criar minha senha"), escapar(o.link))}
    <p style="margin:0 0 8px;font-size:13px;color:${NEUTROS_DE_SAIDA.secundario}">${escapar(t("Ou copie e cole este link no navegador:"))}<br>
      <span style="word-break:break-all;color:${o.marca.accent}">${escapar(o.link)}</span></p>
    <p style="margin:24px 0 0;font-size:13px;color:${NEUTROS_DE_SAIDA.secundario}">${escapar(validade)}</p>`,
    { idioma: o.idioma, preheader: subject },
  );
  return { subject, html, text: [corpo, "", `${t("Criar minha senha")}: ${o.link}`, "", validade].join("\n") };
}
