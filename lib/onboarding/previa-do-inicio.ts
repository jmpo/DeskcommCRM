/**
 * A PRÉVIA DO INÍCIO para quem administra: as telas que o cliente vê, na ordem dele, com
 * uma empresa de exemplo. `/admin/inicio` mostra; `/admin/previa-do-inicio` desenha.
 *
 * As telas são as DE VERDADE, com o estado trocado aqui: prévia feita de cópia envelhece na
 * primeira mudança, e a serventia dela é decidir o que melhorar no que está no ar.
 */
import { montarPassosCurtos, type GuiaCurta } from "./guia-curta";
import type { FatosDaGuia } from "./guia-de-inicio";

export const ROTA_DA_PREVIA = "/admin/previa-do-inicio";

/** Nomes que não são de ninguém, e que se leem igual nas três línguas do site. */
export const EXEMPLO = { empresa: "Aurora", pessoa: "Ana Silva", email: "ana@example.com" } as const;

export const TELAS_DA_PREVIA = [
  { id: "entrada", nome: "Abre o link", oQue: "Quem toca no botão do e-mail ou da página de obrigado entra direto, sem criar senha." },
  { id: "contar", nome: "Conta o que vende", oQue: "Uma pergunta só. O nome, o país e o telefone já vieram do formulário." },
  { id: "atender", nome: "Vê o assistente atender", oQue: "A pessoa faz de cliente. Aqui a resposta é um exemplo pronto: não gasta IA." },
  { id: "numero", nome: "Entra no sistema", oQue: "A guia mostra o que falta. Dentro do sistema, o cliente a vê com o menu ao lado." },
  { id: "conectar", nome: "Conecta o WhatsApp", oQue: "Escolhe entre código, QR ou número oficial. O código e o QR daqui são de exemplo." },
  { id: "conhecimento", nome: "Escreve preços e horários", oQue: "É o que o assistente usa para responder." },
  { id: "ativar", nome: "Ativa as respostas", oQue: "Prova com outro celular ou liga para todos os clientes." },
  { id: "senha", nome: "Cria a senha", oQue: "Por último, com 6 ou mais caracteres." },
  { id: "pronto", nome: "Tudo pronto", oQue: "O assistente já atende, e o aviso dos passos some do sistema." },
] as const;

export type TelaDaPrevia = (typeof TELAS_DA_PREVIA)[number]["id"];

/** Endereço sem tela, ou com uma que não existe, começa do começo. */
export function telaDaPrevia(pedida: string | null | undefined): TelaDaPrevia {
  return TELAS_DA_PREVIA.find((t) => t.id === pedida)?.id ?? "entrada";
}

export function vizinhaDaPrevia(tela: TelaDaPrevia, passo: 1 | -1): TelaDaPrevia | null {
  return TELAS_DA_PREVIA[TELAS_DA_PREVIA.findIndex((t) => t.id === tela) + passo]?.id ?? null;
}

export function enderecoDaPrevia(tela: TelaDaPrevia): string {
  return `${ROTA_DA_PREVIA}?tela=${tela}`;
}

/** A guia como estaria com tudo o que vem ANTES de `tela` já feito. */
export function guiaDeExemplo(tela: "numero" | "conhecimento" | "ativar" | "senha" | "pronto"): GuiaCurta {
  const ordem = ["numero", "conhecimento", "ativar", "senha", "pronto"] as const;
  const jaFez = (passo: (typeof ordem)[number]) => ordem.indexOf(tela) > ordem.indexOf(passo);
  const fatos: FatosDaGuia = {
    canais: jaFez("numero") ? [{ id: "previa", utilizavel: true, aberto: jaFez("ativar"), telefone: null }] : [],
    agentePublicado: jaFez("numero"),
    conhecimento: false,
    iaRespondeu: false,
    retornoAtivo: false,
    pessoas: 1,
  };
  const passos = montarPassosCurtos(fatos, { viu: true, temMemoria: jaFez("conhecimento"), semSenha: !jaFez("senha") });
  const feitos = passos.filter((p) => p.feito).length;
  return { fatos, state: {}, passos, feitos, completa: feitos === passos.length };
}

export type GestoNaPrevia = "deixa" | "avanca" | "volta" | "cala";

/**
 * O que um toque faz na prévia. O que só mexe na tela (abrir um passo, escolher um exemplo,
 * mostrar a senha) segue valendo; o que gravaria ou sairia dali vira «próxima tela» ou nada.
 * É conforto de quem olha: quem GARANTE que nada sai é o navegador, pela CSP desta rota.
 */
export function gestoNaPrevia(alvo: Element, tela: TelaDaPrevia): GestoNaPrevia {
  const toque = alvo.closest("a, button");
  if (!toque) return "deixa";
  if (toque.closest('[role="alertdialog"]')) return toque.nextElementSibling ? "deixa" : "avanca"; // o último botão confirma
  if (toque.closest(".ini-pe")) return "cala";
  if (toque.tagName === "A") return toque.classList.contains("ini-voltar") ? "volta" : toque.classList.contains("ini-botao") ? "avanca" : "cala";
  // Formulário decide no envio, com o que o campo exige; e a conexão troca de forma sem sair da tela.
  if (toque.getAttribute("type") === "submit" || tela === "conectar") return "deixa";
  return toque.classList.contains("ini-botao") ? "avanca" : "deixa";
}
