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
  "Opcional. A empresa vê «x de N clientes» e recebe aviso em 80% e em 100%. Acima de N mais 10%, as conversas novas vão para a equipe em vez da IA.":
    {
      es: "Opcional. La empresa ve «x de N clientes» y recibe un aviso al 80 % y al 100 %. Por encima de N más un 10 %, las conversaciones nuevas pasan al equipo en lugar de la IA.",
    },
  // Fork (9996): a cota passa a valer — painel, avisos, e-mails e a passagem para a equipe.
  "Ao passar de {limite}, as conversas novas vão para a equipe em vez da IA. Quem já estava conversando no dia segue com ela.": {
    es: "Al pasar de {limite}, las conversaciones nuevas van al equipo en lugar de la IA. Quien ya estaba conversando ese día sigue con ella.",
  },
  "A IA parou de atender conversas novas: elas estão indo para a equipe. Ela volta quando o mês virar ou quando você mudar para um plano maior.":
    {
      es: "La IA dejó de atender conversaciones nuevas: están pasando al equipo. Vuelve cuando empiece el próximo mes o cuando cambie a un plan mayor.",
    },
  "Ver planos": { es: "Ver planes" },
  "Sua empresa já usou 80% dos clientes do plano neste mês": { es: "Su empresa ya usó el 80 % de los clientes del plan este mes" },
  "Foram atendidos {usados} de {cota} clientes. Ao passar de {limite}, as conversas novas vão para a equipe em vez da IA. Para a IA seguir atendendo todos, mude para um plano maior.":
    {
      es: "Se atendieron {usados} de {cota} clientes. Al pasar de {limite}, las conversaciones nuevas van al equipo en lugar de la IA. Para que la IA siga atendiendo a todos, cambie a un plan mayor.",
    },
  "Sua empresa usou todos os clientes do plano neste mês": { es: "Su empresa usó todos los clientes del plan este mes" },
  "Foram atendidos {usados} clientes e o plano inclui {cota}. A IA segue atendendo até {limite}, sem custo extra. Depois disso, as conversas novas vão para a equipe até o mês virar ou até você mudar para um plano maior.":
    {
      es: "Se atendieron {usados} clientes y el plan incluye {cota}. La IA sigue atendiendo hasta {limite}, sin costo extra. Después de eso, las conversaciones nuevas van al equipo hasta que empiece el próximo mes o hasta que cambie a un plan mayor.",
    },
  "A IA parou de atender conversas novas neste mês": { es: "La IA dejó de atender conversaciones nuevas este mes" },
  "Foram atendidos {usados} clientes e o plano inclui {cota}. Quem já estava conversando hoje segue com a IA; as conversas novas chegam para a equipe responder. Com um plano maior, a IA volta a atender em até uma hora. Sem mudar de plano, ela volta no dia 1º.":
    {
      es: "Se atendieron {usados} clientes y el plan incluye {cota}. Quien ya estaba conversando hoy sigue con la IA; las conversaciones nuevas llegan al equipo para que las responda. Con un plan mayor, la IA vuelve a atender en una hora como máximo. Sin cambiar de plan, vuelve el día 1.",
    },
  "Conversa nova sem IA: os clientes do plano deste mês acabaram": { es: "Conversación nueva sin IA: se acabaron los clientes del plan de este mes" },
  "A IA não respondeu porque a empresa já usou os clientes que o plano inclui neste mês. O cliente não pediu uma pessoa. A conversa volta para a IA quando o mês virar ou o plano aumentar, se ninguém da equipe assumir antes.":
    {
      es: "La IA no respondió porque la empresa ya usó los clientes que el plan incluye este mes. El cliente no pidió una persona. La conversación vuelve a la IA cuando empiece el próximo mes o se amplíe el plan, si nadie del equipo la toma antes.",
    },
  "Abrir Cobrança": { es: "Abrir Cobros" },
  "Você recebe este aviso porque administra esta instalação.": { es: "Recibe este aviso porque administra esta instalación." },
  // Fork (9997): o teto de IA próprio do teste grátis e o convite para assinar no fim dele.
  "Teto de IA no teste grátis (US$)": { es: "Tope de IA en la prueba gratis (US$)" },
  "Opcional. Vale enquanto a empresa testa sem ter assinado; ao assinar, passa a valer o teto do plano.": {
    es: "Opcional. Vale mientras la empresa prueba sin haber contratado; al contratar, pasa a valer el tope del plan.",
  },
  "no teste": { es: "en la prueba" },
  "A empresa já usou {pct}% da IA incluída no teste grátis. Ao chegar a 100%, as conversas passam para a equipe. Para continuar com a IA, assine em Plano e cobrança.":
    {
      es: "La empresa ya usó el {pct} % de la IA incluida en la prueba gratis. Al llegar al 100 %, las conversaciones pasan al equipo. Para seguir con la IA, contrate el plan en Plan y facturación.",
    },
  "Seu teste grátis acabou": { es: "Su prueba gratis terminó" },
  "Ative seu plano para continuar usando. Sem isso, o acesso é bloqueado em breve e a IA para de responder seus clientes. Seus dados ficam guardados.":
    {
      es: "Active su plan para seguir usando el sistema. Si no, el acceso se bloquea en breve y la IA deja de responder a sus clientes. Sus datos quedan guardados.",
    },
  "Ative seu plano para a IA seguir respondendo seus clientes sem interrupção. Suas conversas e configurações continuam como estão.": {
    es: "Active su plan para que la IA siga respondiendo a sus clientes sin interrupciones. Sus conversaciones y su configuración quedan como están.",
  },
  "Ativar meu plano": { es: "Activar mi plan" },
};
