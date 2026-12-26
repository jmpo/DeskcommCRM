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
    if (!fatos && Object.keys(state).length === 0) return "Ainda não começou";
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

export interface RespostaDoInicio {
  rotulo: string;
  valor: string;
  /** O valor é texto NOSSO (uma opção escolhida), e a tela o traduz; o que a pessoa digitou, não. */
  traduzir: boolean;
}

/** O que a pessoa preencheu. Só o que existe: campo em branco não vira linha. */
export function respostasDoInicio(state: OnboardingState, nomeDoAtendente: string | null): RespostaDoInicio[] {
  const w = state.welcome;
  const linhas: (RespostaDoInicio | null)[] = [
    w?.display_name ? { rotulo: "Negócio", valor: w.display_name, traduzir: false } : null,
    w?.o_que_faz ? { rotulo: "O que faz", valor: w.o_que_faz, traduzir: false } : null,
    w?.timezone ? { rotulo: "Onde atende", valor: FUSOS_DO_ONBOARDING.find((f) => f.id === w.timezone)?.cidade ?? w.timezone, traduzir: true } : null,
    state.ai && !state.ai.skipped && nomeDoAtendente ? { rotulo: "Atendente de IA", valor: nomeDoAtendente, traduzir: false } : null,
    state.ai && !state.ai.skipped && state.ai.prompt_template in JEITO_DE_FALAR
      ? { rotulo: "Jeito de falar", valor: JEITO_DE_FALAR[state.ai.prompt_template as PromptTemplate], traduzir: true }
      : null,
  ];
  return linhas.filter((l): l is RespostaDoInicio => l !== null);
}
