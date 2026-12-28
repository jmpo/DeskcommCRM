/** A guia de início de uma empresa que não existe, para a prévia de quem administra. Só no servidor. */
import { montarPassosCurtos, type GuiaCurta } from "./guia-curta";
import type { FatosDaGuia } from "./guia-de-inicio";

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
