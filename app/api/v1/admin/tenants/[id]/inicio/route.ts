/**
 * GET /api/v1/admin/tenants/[id]/inicio — onde este cliente parou e o que ele já preencheu (fork).
 *
 * Quem oferece teste grátis só via "Onboarding": para saber que a pessoa travou no
 * telefone, ou que respondeu "Trabalho" quando a tela perguntou o que o negócio faz,
 * era preciso abrir o banco. Aqui sai o caminho inteiro, na ordem que ELA vê: o cadastro
 * (com o que veio do formulário do site, se o funil do teste guarda o negócio dela) e cada
 * passo com o que foi preenchido nele. Tudo é lido agora; nada é copiado.
 */
import { type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { senhaPendente } from "@/lib/auth/primeiro-acesso";
import { falhaDaEscritaDePlatformAdmin, requirePlatformAdmin } from "@/lib/auth/requirePlatformAdmin";
import { env } from "@/lib/env";
import { enderecoDasGravacoes } from "@/lib/gravacao/endereco";
import { contextoDoWizard } from "@/lib/onboarding/contexto";
import { formularioDoTeste } from "@/lib/cobranca/funil-do-teste";
import { lerFatosDaGuia } from "@/lib/onboarding/guia-de-inicio";
import { ondeParou, oQuePreencheu, type ContaDoInicio, type DadoDoInicio } from "@/lib/onboarding/onde-parou";
import { resumoDoOnboarding } from "@/lib/onboarding/passos";
import { carregarQuadroAtual } from "@/lib/onboarding/quadro-do-passo";
import { onboardingStateSchema } from "@/lib/schemas/onboarding";
import { createAdminClient } from "@/lib/supabase/admin";

export interface InicioDoCliente {
  /** `null` = já atende clientes. */
  falta: string | null;
  ultimo_acesso: string | null;
  /** O primeiro é o cadastro; os outros, os passos do início na ordem em que a pessoa os vê. */
  passos: { rotulo: string; estado: "feito" | "pulado" | "falta"; dados: DadoDoInicio[] }[];
  /** Onde assistir ao que a pessoa fez nestas telas. `null` = a instalação não grava, ou não grava esta empresa. */
  gravacoes: string | null;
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

  const [ctx, fatos, dono, atendente, quadro, formulario] = await Promise.all([
    contextoDoWizard(id),
    lerFatosDaGuia(admin, id),
    org.created_by ? admin.auth.admin.getUserById(org.created_by) : null,
    admin.from("ai_agents").select("name, system_prompt").eq("organization_id", id).eq("is_default", true).maybeSingle(),
    carregarQuadroAtual(admin, id),
    formularioDoTeste(admin, id),
  ]);
  // "Não consegui ler" não é "não fez": dizer que falta conectar a quem já atende é pior que calar.
  if (!fatos || dono?.error) return fail("internal_error", "Não foi possível ler o início desta empresa.", 500, { requestId });

  const pessoa = dono?.data.user ?? null;
  const lido = onboardingStateSchema.safeParse(org.onboarding_state ?? {});
  const state = lido.success ? lido.data : {};
  const conectados = fatos.canais.filter((c) => c.utilizavel);
  // Sem dono registrado (empresa criada pelo instalador), não há entrada a cobrar.
  const entrou = !pessoa || Boolean(pessoa.last_sign_in_at);
  const conta: ContaDoInicio = {
    atendente: atendente.data ? { nome: atendente.data.name, instrucoes: atendente.data.system_prompt } : null,
    canais: fatos.canais.map((c) => ({ telefone: c.telefone ?? null, conectado: c.utilizavel, aberto: c.aberto })),
    quadro,
  };
  const dados = (segmento: string) => oQuePreencheu(segmento, state, conta);
  const atendendo = fatos.agentePublicado && conectados.some((c) => c.aberto);
  // No início curto o que vem depois mora na guia, e não no wizard: sem estes dois, a ficha
  // terminava em "viu responder" e escondia justamente onde a maioria para.
  const daGuia: InicioDoCliente["passos"] = ctx.curto
    ? [
        { rotulo: "Conectar o WhatsApp", estado: conectados.length > 0 ? "feito" : "falta", dados: dados("connect-whatsapp") },
        { rotulo: "Ligar o atendente", estado: atendendo ? "feito" : "falta", dados: [] },
      ]
    : [];
  const nome = pessoa?.user_metadata?.full_name;
  const inicio: InicioDoCliente = {
    falta: ondeParou(state, ctx, {
      terminou: org.onboarded_at !== null,
      fatos: { entrou, conectou: conectados.length > 0, atendendo },
    }),
    ultimo_acesso: pessoa?.last_sign_in_at ?? null,
    gravacoes: env.POSTHOG_KEY && ctx.curto ? enderecoDasGravacoes(env.POSTHOG_HOST, id) : null,
    passos: [
      {
        rotulo: "Cadastro",
        estado: entrou ? "feito" : "falta",
        dados: [
          ...(typeof nome === "string" && nome ? [{ rotulo: "Nome", valor: nome, traduzir: false }] : []),
          ...(pessoa?.email ? [{ rotulo: "E-mail", valor: pessoa.email, traduzir: false }] : []),
          ...formulario,
          ...(pessoa ? [{ rotulo: "Senha", valor: senhaPendente(pessoa) ? "Ainda não criou" : "Já criada", traduzir: true }] : []),
        ],
      },
      ...resumoDoOnboarding(state, ctx).map((p) => ({
        rotulo: p.rotulo,
        estado: p.feito ? ("feito" as const) : p.pulado ? ("pulado" as const) : ("falta" as const),
        // Ali o atendente nasce do que a pessoa contou, sem a tela "Treinar": as instruções dele aparecem junto da prova.
        dados: ctx.curto && p.segmento === "testar" ? [...dados("setup-ai"), ...dados("testar")] : dados(p.segmento),
      })),
      ...daGuia,
    ],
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
