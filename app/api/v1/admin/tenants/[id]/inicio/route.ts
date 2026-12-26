/**
 * GET /api/v1/admin/tenants/[id]/inicio — onde este cliente parou e o que ele já preencheu (fork).
 *
 * Quem oferece teste grátis só via "Onboarding": para saber que a pessoa travou no
 * telefone, ou que respondeu "Trabalho" quando a tela perguntou o que o negócio faz,
 * era preciso abrir o banco. Aqui saem os passos na ordem que ELA vê, as respostas e o
 * último acesso. Tudo é lido agora; nada é copiado.
 */
import { type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { senhaPendente } from "@/lib/auth/primeiro-acesso";
import { falhaDaEscritaDePlatformAdmin, requirePlatformAdmin } from "@/lib/auth/requirePlatformAdmin";
import { contextoDoWizard } from "@/lib/onboarding/contexto";
import { lerFatosDaGuia } from "@/lib/onboarding/guia-de-inicio";
import { ondeParou, respostasDoInicio, type RespostaDoInicio } from "@/lib/onboarding/onde-parou";
import { resumoDoOnboarding } from "@/lib/onboarding/passos";
import { onboardingStateSchema } from "@/lib/schemas/onboarding";
import { createAdminClient } from "@/lib/supabase/admin";

export interface InicioDoCliente {
  /** `null` = já atende clientes. */
  falta: string | null;
  ultimo_acesso: string | null;
  passos: { rotulo: string; estado: "feito" | "pulado" | "falta" }[];
  respostas: RespostaDoInicio[];
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const requestId = randomUUID();
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return fail("not_found", "Tenant not found", 404, { requestId });

  let atorId: string;
  try {
    atorId = (await requirePlatformAdmin()).user.id;
  } catch (err) {
    return falhaDaEscritaDePlatformAdmin(err, requestId);
  }

  const admin = createAdminClient();
  const { data: org, error } = await admin.from("organizations").select("id, created_by, onboarded_at, onboarding_state").eq("id", id).maybeSingle();
  if (error) return fail("internal_error", error.message, 500, { requestId });
  if (!org) return fail("not_found", "Tenant not found", 404, { requestId });

  const [ctx, fatos, dono, atendente] = await Promise.all([
    contextoDoWizard(id),
    lerFatosDaGuia(admin, id),
    org.created_by ? admin.auth.admin.getUserById(org.created_by) : null,
    admin.from("ai_agents").select("name").eq("organization_id", id).eq("is_default", true).maybeSingle(),
  ]);
  // "Não consegui ler" não é "não fez": dizer que falta conectar a quem já atende é pior que calar.
  if (!fatos || dono?.error) return fail("internal_error", "Não foi possível ler o início desta empresa.", 500, { requestId });

  const pessoa = dono?.data.user ?? null;
  const lido = onboardingStateSchema.safeParse(org.onboarding_state ?? {});
  const state = lido.success ? lido.data : {};
  const conectados = fatos.canais.filter((c) => c.utilizavel);
  const inicio: InicioDoCliente = {
    falta: ondeParou(state, ctx, {
      terminou: org.onboarded_at !== null,
      fatos: {
        // Sem dono registrado (empresa criada pelo instalador), não há senha a cobrar.
        entrou: !pessoa || (Boolean(pessoa.last_sign_in_at) && !senhaPendente(pessoa)),
        conectou: conectados.length > 0,
        atendendo: fatos.agentePublicado && conectados.some((c) => c.aberto),
      },
    }),
    ultimo_acesso: pessoa?.last_sign_in_at ?? null,
    passos: resumoDoOnboarding(state, ctx).map((p) => ({ rotulo: p.rotulo, estado: p.feito ? "feito" : p.pulado ? "pulado" : "falta" })),
    respostas: respostasDoInicio(state, atendente.data?.name ?? null),
  };

  // As respostas são de uma organização alheia a quem lê: a leitura fica registrada, como a do detalhe.
  void audit({
    action: "platform_admin.tenant_viewed",
    actorUserId: atorId,
    actingAsPlatformAdmin: true,
    bypassedRls: true,
    organizationId: id,
    resourceType: "organization",
    resourceId: id,
    requestId,
    metadata: { parte: "inicio" },
  });
  return ok(inicio, { requestId });
}
