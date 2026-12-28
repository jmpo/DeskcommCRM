import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { fonteDoInicio } from "@/app/fonte-do-inicio";
import { EntradaDoPrimeiroAcesso } from "@/app/(public)/login/continuar/_entrada";
import { GuiaDoInicioCurto } from "@/app/app/primeiros-passos/_curta";
import { ConectarWhatsapp } from "@/app/app/primeiros-passos/conectar/_client";
import { CascaDoInicio } from "@/app/onboarding/_components/CascaDoInicio";
import { VejaEleAtender } from "@/app/onboarding/testar/_curto";
import { ContarOQueVende } from "@/app/onboarding/welcome/_curto";
import { requirePlatformAdmin } from "@/lib/auth/requirePlatformAdmin";
import { loadAuthUser, orgAtivaSemPortao } from "@/lib/auth/server";
import { peloCelularDisponivel } from "@/lib/channels/conexao-pelo-celular";
import { umCliqueDisponivel } from "@/lib/channels/conexao-um-clique";
import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";
import { normalizarIdioma } from "@/lib/i18n/idiomas";
import { moduloLigado } from "@/lib/instalacao/modulos";
import { ajudaDeQuemComeca } from "@/lib/onboarding/ajuda";
import { guiaDeExemplo } from "@/lib/onboarding/guia-de-exemplo";
import { linkDeAjuda } from "@/lib/onboarding/link-de-ajuda";
import { EXEMPLO, telaDaPrevia, type TelaDaPrevia } from "@/lib/onboarding/previa-do-inicio";
import { telefoneDeExemplo } from "@/lib/onboarding/telefone-de-exemplo";
import { createAdminClient } from "@/lib/supabase/admin";
import { FUSO_PADRAO } from "@/lib/tempo/fusos";

import { MolduraDaPrevia } from "./_moldura";

import "@/components/inicio/inicio.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Prévia do início — Admin Plataforma",
  robots: { index: false },
};

/**
 * UMA tela do início, com dados de exemplo, para o celular desenhado de `/admin/inicio`.
 *
 * Fica fora de `(protected)` porque ali a casca do painel viria junto; a guarda é a mesma,
 * chamada aqui. Não lê nem grava empresa nenhuma, e o navegador recusa tudo o que saia
 * daqui (`connect-src 'none'; form-action 'none'`, em `next.config.ts`).
 */
export default async function PreviaDoInicioPage({
  searchParams,
}: {
  searchParams: Promise<{ tela?: string }>;
}) {
  const { user } = await requirePlatformAdmin();
  if (!(await moduloLigado(createAdminClient(), "cobranca"))) notFound();
  const tela = telaDaPrevia((await searchParams).tela);
  const idioma = normalizarIdioma((user.user_metadata?.locale as string | undefined) ?? null);
  return (
    <IdiomaProvider locale={idioma}>
      <MolduraDaPrevia key={tela} tela={tela}>
        <Tela tela={tela} idioma={idioma} />
      </MolduraDaPrevia>
    </IdiomaProvider>
  );
}

async function Tela({
  tela,
  idioma,
}: {
  tela: TelaDaPrevia;
  idioma: ReturnType<typeof normalizarIdioma>;
}) {
  if (tela === "entrada") {
    return (
      <EntradaDoPrimeiroAcesso
        token="previa"
        quem={{ nomeCompleto: EXEMPLO.pessoa, idioma }}
        voltando={false}
      />
    );
  }
  const ajuda = await ajudaDeQuemComeca();
  if (tela === "contar" || tela === "atender") {
    return (
      <CascaDoInicio empresa={EXEMPLO.empresa} passos={[]} ajuda={ajuda} outras={[]} previa>
        {tela === "contar" ? (
          <ContarOQueVende orgId="previa" nome={EXEMPLO.empresa} fuso={FUSO_PADRAO} jaContou="" />
        ) : (
          <VejaEleAtender negocio={EXEMPLO.empresa} />
        )}
      </CascaDoInicio>
    );
  }
  // O telefone de exemplo é o do país de quem olha, que é onde ele vende.
  const quemOlha = await loadAuthUser();
  const telefone = telefoneDeExemplo((quemOlha && (await orgAtivaSemPortao(quemOlha))) ?? {});
  if (tela === "conectar") {
    return (
      <DentroDoSistema>
        <div className={`inicio inicio-dentro ini-conectar ${fonteDoInicio.variable}`}>
          <ConectarWhatsapp
            sessionName="previa"
            // As formas que ESTA instalação oferece: é o que o cliente dela vê.
            peloCelular={peloCelularDisponivel()}
            oficial={await umCliqueDisponivel().catch(() => false)}
            qrDireto={false}
            concluindoOficial={false}
            telefoneExemplo={telefone}
            telefoneDoCadastro={telefone}
          />
        </div>
      </DentroDoSistema>
    );
  }
  return (
    <DentroDoSistema>
      <GuiaDoInicioCurto
        guia={guiaDeExemplo(tela)}
        idioma={idioma}
        empresa={EXEMPLO.empresa}
        nomeCompleto={EXEMPLO.pessoa}
        email={EXEMPLO.email}
        diasDeTeste={12}
        telefoneExemplo={telefone}
        linkDaAjuda={ajuda && tela !== "pronto" ? linkDeAjuda(ajuda, "") : null}
        podeOcultar={tela !== "pronto"}
      />
    </DentroDoSistema>
  );
}

/** A folga do `<main>` do sistema: estas telas a descontam para chegar à borda, e sem ela saem cortadas. */
function DentroDoSistema({ children }: { children: React.ReactNode }) {
  return <div className="p-4 sm:p-6">{children}</div>;
}
