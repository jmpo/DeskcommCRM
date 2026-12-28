/** Os modelos de IA que o dono da instalação paga (`lib/cobranca/modelos-do-plano.ts`). */
export const TEXTOS_MODELOS_DO_PLANO = {
  "Este modelo não está incluído no seu plano. Para usá-lo, cadastre a sua própria chave em IA › Credenciais, ou escolha um dos modelos incluídos.": {
    es: "Este modelo no está incluido en su plan. Para usarlo, cargue su propia clave en IA › Credenciales, o elija uno de los modelos incluidos.",
    en: "This model isn't included in your plan. To use it, add your own key in AI › Credentials, or pick one of the included models.",
  },
  "Pede chave própria": { es: "Requiere clave propia", en: "Needs your own key" },
  "Modelos de IA incluídos nos planos": { es: "Modelos de IA incluidos en los planes", en: "AI models included in the plans" },
  "Seus clientes só podem trocar o atendente para um destes modelos, que a sua chave paga. Para usar outro, eles cadastram a própria chave.": {
    es: "Sus clientes solo pueden cambiar el asistente a uno de estos modelos, que paga la clave de usted. Para usar otro, cargan su propia clave.",
    en: "Your customers can only switch the assistant to one of these models, which your key pays for. To use another, they add their own key.",
  },
  "Nenhum marcado: os clientes podem usar qualquer modelo com a sua chave.": {
    es: "Ninguno marcado: los clientes pueden usar cualquier modelo con la clave de usted.",
    en: "None selected: customers can use any model with your key.",
  },
  "{n} marcados": { es: "{n} marcados", en: "{n} selected" },
  "Preço de entrada e de saída por 1 milhão de tokens. O que já está em uso continua funcionando, e o modelo padrão de cada empresa vale sempre.": {
    es: "Precio de entrada y de salida por 1 millón de tokens. Lo que ya está en uso sigue funcionando, y el modelo predeterminado de cada empresa vale siempre.",
    en: "Input and output price per 1 million tokens. What is already in use keeps working, and each company's default model is always allowed.",
  },
  "Salvar modelos": { es: "Guardar modelos", en: "Save models" },
  "Modelos salvos.": { es: "Modelos guardados.", en: "Models saved." },
  "Escolha os modelos da lista.": { es: "Elija los modelos de la lista.", en: "Pick the models from the list." },
} as const;
