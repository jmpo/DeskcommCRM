/**
 * PATCH /api/v1/admin/cobranca/recuperacao — os e-mails de ajuda do teste grátis, o funil
 * que acompanha cada um e os dias a mais de quem não conectou (fork). A única escritora de `TESTE_GRATIS_*`.
 *
 * O funil tem de ser de uma empresa em que quem salva é administrador: o sistema passa
 * a mover negócios dele, e dali se vê o andamento das empresas em teste.
 *
 * `exclusao` liga a limpeza das contas de teste paradas (`lib/cobranca/limpeza-do-teste.ts`).
 *
 * `whatsapp` é o número de quem ajuda (`lib/onboarding/ajuda.ts`); vazio, a ajuda some.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { falhaDaEscritaDePlatformAdmin, requirePlatformAdminEscrita, type PlatformAdminContext } from "@/lib/auth/requirePlatformAdmin";
import { recuperacaoDoTeste } from "@/lib/cobranca/configuracao";
import { funisDeQuemAdministra } from "@/lib/cobranca/funis-de-quem-administra";
import { DIAS_EXTRAS_MAXIMO } from "@/lib/cobranca/vocabulario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { gravarPelaTela, voltarAoAmbiente } from "@/lib/instalacao/config";
import { moduloLigado } from "@/lib/instalacao/modulos";
import { numeroDeAjuda } from "@/lib/onboarding/link-de-ajuda";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const corpoSchema = z.strictObject({
  emails: z.boolean(),
  funil_id: z.string().uuid().nullable(),
  whatsapp: z.string().trim().max(32),
  dias_extras: z.number().int().min(0).max(DIAS_EXTRAS_MAXIMO),
  exclusao: z.boolean(),
});

export async function PATCH(req: NextRequest) {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  let ctx: PlatformAdminContext;
  try {
    ctx = await requirePlatformAdminEscrita();
  } catch (err) {
    return falhaDaEscritaDePlatformAdmin(err, requestId);
  }
  const admin = createAdminClient();
  if (!(await moduloLigado(admin, "cobranca"))) return fail("not_found", "Not found", 404, { requestId });
  const corpo = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) return fail("validation_failed", "Escolha um funil da lista.", 422, { requestId, details: corpo.error.flatten() });
  const { emails, funil_id: funilId, dias_extras: diasExtras, exclusao } = corpo.data;
  const whatsapp = numeroDeAjuda(corpo.data.whatsapp);
  if (corpo.data.whatsapp !== "" && whatsapp === null) {
    return fail("validation_failed", "Escreva o WhatsApp de ajuda com o código do país.", 422, { requestId });
  }
  const de = await recuperacaoDoTeste();
  // Só confere o funil que MUDOU: outro administrador salva os e-mails sem ter acesso à empresa do funil.
  if (funilId !== null && funilId !== de.funilId && !(await funisDeQuemAdministra(admin, ctx.user.id)).some((f) => f.id === funilId)) {
    return fail("validation_failed", "Escolha um funil da lista.", 422, { requestId });
  }

  const gravados = await Promise.all([
    gravarPelaTela("TESTE_GRATIS_EMAILS", emails ? "ligado" : "desligado", { ehSegredo: false, ator: ctx.user.id }),
    funilId === null
      ? voltarAoAmbiente("TESTE_GRATIS_FUNIL")
      : gravarPelaTela("TESTE_GRATIS_FUNIL", funilId, { ehSegredo: false, ator: ctx.user.id }),
    gravarPelaTela("TESTE_GRATIS_DIAS_EXTRAS", String(diasExtras), { ehSegredo: false, ator: ctx.user.id }),
    gravarPelaTela("TESTE_GRATIS_EXCLUSAO", exclusao ? "ligado" : "desligado", { ehSegredo: false, ator: ctx.user.id }),
    whatsapp === null
      ? voltarAoAmbiente("AJUDA_WHATSAPP")
      : gravarPelaTela("AJUDA_WHATSAPP", whatsapp, { ehSegredo: false, ator: ctx.user.id }),
  ]);
  if (gravados.some((g) => !g.ok)) return fail("internal_error", "Não foi possível salvar.", 500, { requestId });
  void audit({
    action: "cobranca.recuperacao_salva",
    actorUserId: ctx.user.id,
    actingAsPlatformAdmin: true,
    bypassedRls: true,
    resourceType: "platform_config",
    requestId,
    metadata: { de, para: { emails, funilId, diasExtras, exclusao, comWhatsApp: whatsapp !== null } },
  });
  return ok({ emails, funil_id: funilId, whatsapp, dias_extras: diasExtras, exclusao }, { requestId });
}
