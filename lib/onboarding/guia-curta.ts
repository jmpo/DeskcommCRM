/**
 * A GUIA DE QUEM COMEÇA PELO INÍCIO CURTO (`ContextoDoPasso.curto`) — os seis passos que
 * a pessoa vê ao entrar, os dois primeiros já feitos.
 *
 * Os fatos são os mesmos da guia de sempre (`guia-de-inicio.ts`), lidos do banco e nunca
 * marcados à mão. Muda o que se pede: o caminho até o assistente responder a um cliente,
 * e a senha por último, porque quem chegou pelo link entrou sem criar uma.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { senhaPendente } from "@/lib/auth/primeiro-acesso";
import type { OnboardingState } from "@/lib/schemas/onboarding";

import { lerFatosDaGuia, type FaixaDaGuia, type FatosDaGuia } from "./guia-de-inicio";

export type IdDoPassoCurto = "contou" | "viu" | "numero" | "conhecimento" | "ativar" | "senha";

export interface PassoCurto {
  id: IdDoPassoCurto;
  /** Em português: a tela traduz. Feito, o título conta o que a pessoa fez. */
  titulo: string;
  feito: boolean;
}

export interface GuiaCurta {
  fatos: FatosDaGuia;
  state: OnboardingState;
  passos: PassoCurto[];
  feitos: number;
  completa: boolean;
}

export function montarPassosCurtos(f: FatosDaGuia, o: { viu: boolean; temMemoria: boolean; semSenha: boolean }): PassoCurto[] {
  const conectados = f.canais.filter((c) => c.utilizavel);
  const passo = (id: IdDoPassoCurto, feito: boolean, aFazer: string, jaFez: string): PassoCurto => ({ id, feito, titulo: feito ? jaFez : aFazer });
  return [
    // Só se chega à guia depois dele: o início não termina sem esta resposta.
    passo("contou", true, "Conte o que você vende", "Contou o que vende"),
    passo("viu", o.viu || f.iaRespondeu, "Veja o seu assistente atender", "Viu o seu assistente atender"),
    passo("numero", conectados.length > 0, "Conecte seu WhatsApp", "Conectou seu WhatsApp"),
    passo("conhecimento", f.conhecimento || o.temMemoria, "Acrescente preços e horários", "Acrescentou preços e horários"),
    passo("ativar", f.agentePublicado && conectados.some((c) => c.aberto), "Ative as respostas", "Ativou as respostas"),
    passo("senha", !o.semSenha, "Crie sua senha", "Criou sua senha"),
  ];
}

/** `null` = não deu para ler. Quem chama não mostra guia, nunca uma guia errada. */
export async function lerGuiaCurta(admin: SupabaseClient, orgId: string, userId: string): Promise<GuiaCurta | null> {
  const [fatos, org, memoria, pessoa] = await Promise.all([
    lerFatosDaGuia(admin, orgId),
    admin.from("organizations").select("onboarding_state").eq("id", orgId).maybeSingle(),
    admin.from("org_memory_pointers").select("version_id").eq("organization_id", orgId).maybeSingle(),
    admin.auth.admin.getUserById(userId),
  ]);
  if (!fatos || org.error || memoria.error || pessoa.error) return null;
  const state = (org.data?.onboarding_state as OnboardingState | null) ?? {};
  const passos = montarPassosCurtos(fatos, {
    viu: Boolean(state.teste?.respondeu),
    temMemoria: memoria.data !== null,
    semSenha: senhaPendente(pessoa.data.user),
  });
  const feitos = passos.filter((p) => p.feito).length;
  return { fatos, state, passos, feitos, completa: feitos === passos.length };
}

export async function lerFaixaDaGuiaCurta(admin: SupabaseClient, orgId: string, userId: string): Promise<FaixaDaGuia> {
  const guia = await lerGuiaCurta(admin, orgId, userId);
  const proximo = guia?.passos.find((p) => !p.feito);
  return guia && proximo ? { feitos: guia.feitos, total: guia.passos.length, proximo: proximo.titulo } : null;
}
