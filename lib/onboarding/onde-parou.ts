/**
 * ONDE CADA CLIENTE PAROU (fork) — uma definição só, para a ficha e a lista de empresas
 * e para o funil de quem vende (`lib/cobranca/funil-do-teste.ts`).
 *
 * O estado do wizard sozinho engana: medido em 26/12/2026, duas de oito pessoas pularam
 * tudo e chegaram à última tela, então "falta só terminar" — quando o que faltava era
 * conectar o WhatsApp. Por isso, acabado o wizard, quem responde são os fatos da conta.
 */
import { FUSOS_DO_ONBOARDING } from "@/lib/tempo/fusos";
import type { OnboardingState, PromptTemplate } from "@/lib/schemas/onboarding";

import { proximoPasso, type ContextoDoPasso } from "./passos";

const O_QUE_FALTA: Record<string, string> = {
  welcome: "Contar o que o negócio faz",
  "setup-ai": "Treinar o atendente",
  testar: "Ver o atendente responder",
  "connect-whatsapp": "Conectar o WhatsApp",
  "connect-nuvemshop": "Conectar a loja",
  funil: "Escolher o quadro de clientes",
  "invite-team": "Convidar a equipe",
};

/** Parou antes de ver o atendente pronto: ainda não é hora de falar em conectar o WhatsApp. */
export function faltaTreinar(falta: string | null): boolean {
  return falta !== null && [O_QUE_FALTA.welcome, O_QUE_FALTA["setup-ai"], O_QUE_FALTA.testar].includes(falta);
}

export interface FatosDoInicio {
  entrou: boolean;
  conectou: boolean;
  atendendo: boolean;
}

/**
 * O que falta para a conta começar a atender; `null` = já atende. Sem `fatos` (a lista,
 * que não lê cada conta), responde só pelo wizard. Textos em português: a tela traduz.
 */
export function ondeParou(state: OnboardingState, ctx: ContextoDoPasso, o: { terminou: boolean; fatos?: FatosDoInicio }): string | null {
  const { fatos } = o;
  if (fatos?.atendendo) return null;
  if (fatos && !fatos.entrou) return "Criar a senha e entrar";
  if (!o.terminou) {
    // `cadastro` vem do formulário do site, antes de a pessoa abrir qualquer tela.
    if (!fatos && Object.keys(state).every((k) => k === "cadastro")) return "Ainda não começou";
    const passo = proximoPasso(state, ctx);
    if (passo) return O_QUE_FALTA[passo.segmento] ?? passo.rotulo;
  }
  if (fatos ? !fatos.conectou : state.whatsapp?.skipped) return O_QUE_FALTA["connect-whatsapp"]!;
  return "Ligar o atendente";
}

/** O jeito de falar escolhido em "Treinar" — a tela do passo mostra estes mesmos nomes. */
export const JEITO_DE_FALAR: Record<PromptTemplate, string> = {
  ecommerce_friendly: "Próximo e caloroso",
  ecommerce_professional: "Objetivo e cordial",
  support_minimal: "Curto e prático",
};

export interface DadoDoInicio {
  rotulo: string;
  valor: string;
  /** O valor é texto NOSSO (uma opção escolhida), e a tela o traduz; o que a pessoa digitou, não. */
  traduzir: boolean;
}

/** O que existe na conta e o estado do wizard não guarda. */
export interface ContaDoInicio {
  atendente: { nome: string; instrucoes: string } | null;
  canais: { telefone: string | null; conectado: boolean; aberto: boolean }[];
  quadro: { nome: string; colunas: string[] } | null;
}

/** O que a pessoa preencheu em UM passo. Só o que existe: campo em branco não vira linha. */
export function oQuePreencheu(segmento: string, state: OnboardingState, conta: ContaDoInicio): DadoDoInicio[] {
  const dela = (rotulo: string, valor: string | null | undefined) => (valor?.trim() ? [{ rotulo, valor: valor.trim(), traduzir: false }] : []);
  const nosso = (rotulo: string, valor: string) => [{ rotulo, valor, traduzir: true }];
  switch (segmento) {
    case "welcome": {
      const w = state.welcome;
      if (!w) return [];
      return [
        ...dela("Negócio", w.display_name),
        ...dela("O que faz", w.o_que_faz),
        ...nosso("Onde atende", FUSOS_DO_ONBOARDING.find((f) => f.id === w.timezone)?.cidade ?? w.timezone),
      ];
    }
    case "setup-ai": {
      if (!state.ai || state.ai.skipped) return [];
      const jeito = JEITO_DE_FALAR[state.ai.prompt_template as PromptTemplate];
      return [
        ...dela("Atendente de IA", conta.atendente?.nome),
        ...(jeito ? nosso("Jeito de falar", jeito) : []),
        ...(state.treino?.respostas ?? []).flatMap((r) => dela(r.rotulo, r.valor)),
        ...dela("Instruções", conta.atendente?.instrucoes),
      ];
    }
    case "testar":
      return state.teste && !state.teste.skipped ? nosso("Ele respondeu", state.teste.respondeu ? "Sim" : "Não") : [];
    case "connect-whatsapp":
      return conta.canais.flatMap((c) => [
        ...dela("Número", c.telefone),
        ...nosso("Conexão", c.conectado ? "Conectado" : "Desconectado"),
        ...(c.conectado ? nosso("A IA responde a", c.aberto ? "Todos os clientes" : "Só aos números de teste") : []),
      ]);
    case "funil":
      return state.funil && !state.funil.skipped ? dela(conta.quadro?.nome ?? "", conta.quadro?.colunas.join(" · ")) : [];
    case "invite-team":
      return state.team && !state.team.skipped ? dela("Convites enviados", String(state.team.invites_sent)) : [];
    default:
      return [];
  }
}
