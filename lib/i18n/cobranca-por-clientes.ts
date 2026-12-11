/**
 * Fork (migration 9991): os textos do painel de «Plano e cobrança» quando o
 * plano é vendido por CLIENTES ATENDIDOS — «1.234 de 3.000», a IA do plano em
 * porcentagem e o aviso de 80% sem o custo em dólares.
 *
 * Num arquivo à parte, como `onboarding-entendivel.ts`, para não disputar
 * linhas com o dicionário grande da upstream. Mesmo contrato: a chave é o
 * português. O espanhol já sai em «usted» (nenhuma destas frases tem «tú»), e o
 * inglês das mesmas chaves está em `traducoes/en.json`.
 *
 * ⚠️ Este arquivo entra na cadeia do dicionário, que é lida pela seleção de
 * `pnpm cercas` (`vitest.cercas.ts`): citar um global do navegador aqui — até
 * dentro de uma frase — tira o guarda de i18n da seleção.
 */
type Linha = Record<string, { es: string }>;

export const TEXTOS_COBRANCA_POR_CLIENTES: Linha = {
  "Clientes atendidos no mês": { es: "Clientes atendidos en el mes" },
  "IA do plano": { es: "IA del plan" },
  "{pct}% usado": { es: "{pct} % usado" },
  "Ao chegar a 100%, a IA para e as conversas passam para a equipe.": {
    es: "Al llegar al 100 %, la IA se detiene y las conversaciones pasan al equipo.",
  },
  "Neste mês a empresa já usou {pct}% da IA incluída no plano. Ao chegar a 100%, as conversas passam para a equipe. Para aumentar, troque de plano em Plano e cobrança.":
    {
      es: "Este mes la empresa ya usó el {pct} % de la IA incluida en el plan. Al llegar al 100 %, las conversaciones pasan al equipo. Para ampliarlo, cambie de plan en Plan y facturación.",
    },
  // Formulário de planos do admin (/admin/cobranca).
  "Clientes por mês": { es: "Clientes por mes" },
  "Opcional. Só informa: a empresa vê «x de N clientes». Quem corta é o teto de IA.": {
    es: "Opcional. Solo informa: la empresa ve «x de N clientes». Lo que corta es el tope de IA.",
  },
};
