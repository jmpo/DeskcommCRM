import Link from "next/link";

import { fonteDoInicio } from "@/app/fonte-do-inicio";
import { Mascote } from "@/components/inicio/Mascote";
import { Realce } from "@/components/inicio/Realce";
import { OcultarGuiaDeInicio } from "@/components/shell/FaixaDaGuiaDeInicio";
import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";
import type { GuiaCurta } from "@/lib/onboarding/guia-curta";
import { primeiroNome } from "@/lib/onboarding/primeiro-nome";

import { PassosDaGuia } from "./_passos";

import "@/components/inicio/inicio.css";

/** As quatro telas em que o dia a dia acontece: a pessoa as conhece antes de precisar delas. */
const SECOES = [
  { href: "/app/inbox", nome: "Inbox", oQue: "Todas as suas conversas em um lugar", cor: "ceu", desenho: <path d="M4 5h16v11H9l-5 4V5Z" /> },
  { href: "/app/kanban", nome: "Funis", oQue: "Em que ponto está cada venda", cor: "creme", desenho: <path d="M4 5h16l-6 8v6l-4-2v-4L4 5Z" /> },
  {
    href: "/app/contacts",
    nome: "Contatos",
    oQue: "Quem escreveu e o que pediu",
    cor: "lilas",
    desenho: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 20c1-4 4-6 8-6s7 2 8 6" />
      </>
    ),
  },
  {
    href: "/app/connections",
    nome: "Conexões",
    oQue: "Seus números, em um só lugar",
    cor: "rosa",
    desenho: <path d="M9 15l6-6M10 6l2-2a5 5 0 0 1 7 7l-2 2M14 18l-2 2a5 5 0 0 1-7-7l2-2" />,
  },
] as const;

/** O que falta para o assistente atender, dito numa frase: é o que decide se a pessoa segue agora. */
function situacao(guia: GuiaCurta): string {
  const feito = (id: string) => guia.passos.some((p) => p.id === id && p.feito);
  if (feito("ativar")) return guia.completa ? "Tudo pronto: seu assistente já está atendendo." : "Seu assistente já está atendendo. Faltam só uns detalhes.";
  return feito("numero") ? "Seu WhatsApp já está conectado. Falta ativar as respostas." : "Seu assistente já sabe atender. Falta dar a ele o seu WhatsApp.";
}

export function GuiaDoInicioCurto({
  guia,
  idioma,
  empresa,
  nomeCompleto,
  email,
  diasDeTeste,
  telefoneExemplo,
  linkDaAjuda,
  podeOcultar,
}: {
  guia: GuiaCurta;
  idioma: Idioma;
  empresa: string;
  nomeCompleto: string | null;
  email: string;
  diasDeTeste: number | null;
  telefoneExemplo: string;
  linkDaAjuda: string | null;
  podeOcultar: boolean;
}) {
  const t = (texto: string) => traduzir(texto, idioma);
  const nome = primeiroNome(nomeCompleto);
  const canal = guia.fatos.canais.find((c) => c.utilizavel && !c.aberto && c.id);
  const perguntas = guia.state.treino?.perguntas.map((p) => p.rotulo) ?? [];

  return (
    <div className={`inicio inicio-dentro ini-guia ${fonteDoInicio.variable}`} data-testid="guia-do-inicio-curto">
      <header className="ini-guia-topo">
        <div className="ini-guia-linha">
          <div className="ini-guia-saudacao">
            <h1 className="ini-titulo">{nome ? <Realce texto={t("Olá, [{nome}]!")} nome={nome} /> : t("Primeiros passos")}</h1>
            <p className="ini-texto">{t(situacao(guia))}</p>
          </div>
          <Mascote pose="festeja" />
          {diasDeTeste !== null && (
            <span className="ini-selo">{t(diasDeTeste === 1 ? "1 dia de teste" : "{n} dias de teste").replace("{n}", String(diasDeTeste))}</span>
          )}
        </div>
      </header>
      <div className="ini-guia-corpo">
        <PassosDaGuia
          // Um passo que se completa abre o próximo: a lista recomeça do primeiro pendente.
          key={guia.passos.map((p) => Number(p.feito)).join("")}
          passos={guia.passos}
          empresa={empresa}
          email={email}
          esqueleto={perguntas.length > 0 ? perguntas : [t("Preços"), t("Horários"), t("Entregas")]}
          canal={canal?.id ? { id: canal.id, telefone: canal.telefone ?? null } : null}
          publicado={guia.fatos.agentePublicado}
          telefoneExemplo={telefoneExemplo}
        />
        <section className="ini-secao">
          <h2>{t("Conheça o seu sistema")}</h2>
          <div className="ini-azulejos">
            {SECOES.map((s) => (
              <Link key={s.href} href={s.href} className="ini-azulejo" style={{ background: `var(--ini-${s.cor})` }}>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  {s.desenho}
                </svg>
                <strong>{t(s.nome)}</strong>
                <span>{t(s.oQue)}</span>
              </Link>
            ))}
          </div>
        </section>
        <div className="ini-pe">
          {linkDaAjuda && (
            <a href={linkDaAjuda} target="_blank" rel="noreferrer" className="ini-link">
              {t("Travou em algum passo? Fale com a gente no WhatsApp")}
            </a>
          )}
          {podeOcultar && <OcultarGuiaDeInicio porExtenso />}
        </div>
      </div>
    </div>
  );
}
