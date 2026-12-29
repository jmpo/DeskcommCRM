/**
 * O QUE UMA GRAVAÇÃO DAS TELAS DE INÍCIO PODE LEVAR (fork).
 *
 * A gravação existe para ver ONDE a pessoa trava, e vai para um serviço de fora. Por isso
 * a regra é a de quem nega por padrão: todo texto, todo campo e todo atributo saem
 * tapados, e só passa o que está nas listas daqui — a cara da tela e as frases que o
 * PRODUTO escreveu (botões, títulos dos passos, avisos de erro). Nome, telefone, e-mail,
 * conversa, QR e código de conexão não estão em lista nenhuma: uma tela nova nasce tapada.
 *
 * Quem prova é `lib/gravacao/gravador.test.tsx`, com o gravador de verdade.
 */

/** Frases do produto, e só elas: elemento que escreve um dado da pessoa não entra aqui. */
const TEXTO_DO_PRODUTO = [
  ".ini-botao",
  ".ini-erro",
  ".ini-rotulo",
  ".ini-passos",
  ".ini-linha",
  ".ini-painel > h3",
  ".ini-forma",
  ".ini-explica",
  ".ini-exemplo",
  ".ini-caixa button",
  ".ini-caixa [role='alert']",
].join(", ");

/** O que desenha a tela sem dizer nada de ninguém. `_cssText` é a folha de estilo, na forma do gravador. */
const ATRIBUTOS_DE_DESENHO = new Set([
  "class", "style", "type", "role", "rel", "media", "dir", "lang", "hidden", "disabled", "checked", "open", "inert", "rows",
  "width", "height", "viewbox", "d", "cx", "cy", "r", "x", "y", "x1", "y1", "x2", "y2", "rx", "ry", "points", "transform",
  "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "fill-rule", "clip-rule", "opacity", "xmlns",
  "aria-hidden", "aria-checked", "aria-pressed", "aria-expanded", "aria-disabled", "aria-busy", "data-state", "data-feito", "data-passo", "data-status",
  "_csstext",
]);

export function taparTexto(texto: string, elemento: Element | null): string {
  if (elemento?.closest(TEXTO_DO_PRODUTO)) return texto.replace(/\d{4,}/g, (n) => "*".repeat(n.length));
  return texto.replace(/\S/g, "*");
}

export function taparAtributo(nome: string, valor: string, elemento?: Element): string {
  const n = nome.toLowerCase();
  if (ATRIBUTOS_DE_DESENHO.has(n) || n.startsWith("rr_")) return valor;
  // O tema e o template da aparência moram em `data-*` da raiz: sem eles a tela perde a cor.
  if (elemento && n.startsWith("data-") && (elemento.localName === "html" || elemento.localName === "body")) return valor;
  if (n === "href" && elemento?.localName === "link") return enderecoSemDados(valor);
  // O desenho do mascote é arquivo nosso. Qualquer outra imagem pode ser o QR ou a foto de alguém.
  if (n === "src" && /\/inicio\/[a-z-]+\.webp$/.test(valor)) return valor;
  return "*";
}

/**
 * O endereço diz em que tela a pessoa está, e mais nada: sem consulta e sem âncora. Só as
 * telas do sistema mostram o caminho — `/entrar/<código>` carrega a chave de entrada da conta.
 */
export function enderecoSemDados(endereco: string): string {
  let url: URL;
  try {
    url = new URL(endereco);
  } catch {
    return "";
  }
  return /^\/(onboarding|app|_next)(\/|$)/.test(url.pathname) ? url.origin + url.pathname : url.origin;
}

/** As propriedades de um evento: endereço vira `enderecoSemDados`, e o de onde a pessoa veio não vai. */
export function limparPropriedades(propriedades: Record<string, unknown>): Record<string, unknown> {
  const limpas: Record<string, unknown> = {};
  for (const [chave, valor] of Object.entries(propriedades)) {
    if (/referr|utm_|title|search|pathname/i.test(chave)) continue;
    if (typeof valor === "string" && /^https?:\/\//i.test(valor)) limpas[chave] = enderecoSemDados(valor);
    else if (chave !== "$snapshot_data" && valor && typeof valor === "object" && !Array.isArray(valor)) limpas[chave] = limparPropriedades(valor as Record<string, unknown>);
    else limpas[chave] = valor;
  }
  return limpas;
}
