import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { fonteDoInicio } from "@/app/fonte-do-inicio";
import { loadOnboardingState } from "@/app/actions/onboarding/_shared";
import { GravacaoDoInicio } from "@/components/inicio/GravacaoDoInicio";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { roleAtLeast } from "@/lib/auth/types";
import { peloCelularDisponivel } from "@/lib/channels/conexao-pelo-celular";
import { umCliqueDisponivel } from "@/lib/channels/conexao-um-clique";
import { lerEstadoDoCanal } from "@/lib/channels/estado";
import { nomeCurtoDaSessao } from "@/lib/channels/nome-da-sessao";
import { listSelectableChannels } from "@/lib/channels/selectable";
import { comecaCurto } from "@/lib/onboarding/contexto";
import { ROTA_DA_GUIA } from "@/lib/onboarding/rotas-da-guia";
import { telefoneDeExemplo } from "@/lib/onboarding/telefone-de-exemplo";
import { createAdminClient } from "@/lib/supabase/admin";

import { ConectarWhatsapp } from "./_client";

import "@/components/inicio/inicio.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Conectar o WhatsApp" };

/** O primeiro número, sem sair da guia. Os outros números e os ajustes ficam em Conexões. */
export default async function ConectarPage({ searchParams }: { searchParams: Promise<{ forma?: string; parceiro_estado?: string }> }) {
  const [{ forma, parceiro_estado: volta }, user] = await Promise.all([searchParams, requireAuth()]);
  const org = await resolveActiveOrg(user);
  if (!org) redirect("/app");
  if (!roleAtLeast(org.role, "admin")) redirect("/403");

  const [oficial, conectado, telefoneDoCadastro, curto] = await Promise.all([
    umCliqueDisponivel().catch(() => false),
    // Conectado, e não "existe": quem pediu um código e largou no meio já tem a linha, e precisa voltar aqui.
    listSelectableChannels(createAdminClient(), org.orgId).then((c) => c.some((x) => lerEstadoDoCanal(x.status).utilizavel), () => false),
    loadOnboardingState(org.orgId).then((r) => r.state.cadastro?.telefone, () => undefined),
    comecaCurto(org.orgId),
  ]);
  const peloCelular = peloCelularDisponivel();
  // Já conectou (outra aba, ou o botão de voltar do navegador): a guia mostra o próximo
  // passo. A volta da Meta é a exceção — é aqui que ela se conclui.
  if (conectado && !volta) redirect(ROTA_DA_GUIA);
  if (!peloCelular && !oficial) redirect("/app/connections");

  return (
    <div className={`inicio inicio-dentro ini-conectar ${fonteDoInicio.variable}`}>
      <ConectarWhatsapp
        sessionName={nomeCurtoDaSessao(org.orgId)}
        peloCelular={peloCelular}
        oficial={oficial}
        qrDireto={forma === "qr" && peloCelular && !volta}
        concluindoOficial={Boolean(volta)}
        telefoneExemplo={telefoneDeExemplo(org)}
        telefoneDoCadastro={telefoneDoCadastro}
      />
      {curto && <GravacaoDoInicio orgId={org.orgId} user={user} />}
    </div>
  );
}
