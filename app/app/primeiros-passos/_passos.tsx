"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useState, useTransition } from "react";

import { updatePassword } from "@/app/actions/auth/updatePassword";
import { ativarAgente } from "@/app/actions/onboarding/ativarAgente";
import { marcarAssistenteVisto } from "@/app/actions/onboarding/entrarNoSistema";
import { ConversaDeProva } from "@/components/inicio/ConversaDeProva";
import { Mascote } from "@/components/inicio/Mascote";
import { Barra, Visto } from "@/components/inicio/Pecas";
import { LigarAtendente } from "@/components/onboarding/LigarAtendente";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { MINIMO_DA_SENHA } from "@/lib/auth/schemas";
import type { IdDoPassoCurto, PassoCurto } from "@/lib/onboarding/guia-curta";
import { ROTA_DE_CONECTAR } from "@/lib/onboarding/rotas-da-guia";

interface Props {
  passos: PassoCurto[];
  empresa: string;
  email: string;
  /** O começo de cada linha do campo de preços e horários, já no idioma da empresa. */
  esqueleto: string[];
  /** O número conectado que ainda não responde a ninguém. */
  canal: { id: string; telefone: string | null } | null;
  publicado: boolean;
  telefoneExemplo: string;
}

/**
 * A lista e o passo escolhido. No celular o passo abre no lugar da linha; no computador,
 * ao lado (é o CSS que muda: a marcação é uma só).
 */
export function PassosDaGuia(props: Props) {
  const t = useT();
  const { passos } = props;
  const [aberto, setAberto] = useState<IdDoPassoCurto | null>(passos.find((p) => !p.feito)?.id ?? null);
  const feitos = passos.filter((p) => p.feito).length;

  return (
    <section className="ini-cartao ini-lista" aria-label={t("Primeiros passos")}>
      <div className="ini-lista-topo">
        <h2>{t("Primeiros passos")}</h2>
        <span data-testid="progresso-da-guia">
          {t("{feitos} de {total} prontos").replace("{feitos}", String(feitos)).replace("{total}", String(passos.length))}
        </span>
      </div>
      <Barra feitos={feitos} total={passos.length} />
      {passos.map((p) => (
        <Fragment key={p.id}>
          {p.feito ? (
            <div className="ini-linha" data-passo={p.id} data-feito="true">
              <span className="ini-ponto">
                <Visto />
              </span>
              <span>{t(p.titulo)}</span>
            </div>
          ) : (
            <button type="button" className="ini-linha" data-passo={p.id} data-feito="false" aria-expanded={p.id === aberto} onClick={() => setAberto(p.id)}>
              <span className="ini-ponto" />
              <span>{t(p.titulo)}</span>
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden>
                <path d="m7 4 5 5-5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
          {p.id === aberto && (
            <div className="ini-painel" data-testid={`painel-${p.id}`}>
              <h3>{t(p.titulo)}</h3>
              <Painel id={p.id} {...props} aoAbrir={setAberto} />
            </div>
          )}
        </Fragment>
      ))}
      {aberto === null && (
        <div className="ini-painel" data-testid="guia-completa">
          <h3>{t("Seu assistente já está atendendo")}</h3>
          <p>{t("As conversas chegam na sua Inbox, e você pode responder quando quiser.")}</p>
          <div className="ini-painel-acoes">
            <Link href="/app/inbox" className="ini-botao ini-botao-medio">
              {t("Ver minhas conversas")}
            </Link>
          </div>
          <Mascote pose="festeja" />
        </div>
      )}
      <div className="ini-lista-fim" />
    </section>
  );
}

function Painel({ id, aoAbrir, ...p }: Props & { id: IdDoPassoCurto; aoAbrir: (id: IdDoPassoCurto) => void }) {
  switch (id) {
    case "viu":
      return <VerAtender empresa={p.empresa} />;
    case "numero":
      return <ConectarNumero />;
    case "conhecimento":
      return <PrecosEHorarios esqueleto={p.esqueleto} />;
    case "ativar":
      return <AtivarRespostas {...p} aoAbrir={aoAbrir} />;
    case "senha":
      return <CriarSenha email={p.email} />;
    default:
      return null;
  }
}

/** Quem entrou sem testar faz a prova aqui. O passo só se fecha no botão: antes disso a resposta sumiria da tela. */
function VerAtender({ empresa }: { empresa: string }) {
  const t = useT();
  const router = useRouter();
  const [viu, setViu] = useState(false);
  return (
    <>
      <p>{t("Faça de cliente: toque em enviar e veja o que ele responde.")}</p>
      <ConversaDeProva
        negocio={empresa}
        aoResponder={() => {
          setViu(true);
          void marcarAssistenteVisto();
        }}
      />
      {viu && (
        <button type="button" className="ini-botao ini-botao-medio" onClick={() => router.refresh()}>
          {t("Continuar")}
        </button>
      )}
    </>
  );
}

function ConectarNumero() {
  const t = useT();
  return (
    <>
      <p>{t("Com o número que você já usa. Ninguém recebe respostas até você ativar.")}</p>
      <div className="ini-painel-acoes ini-so-celular">
        <Link href={ROTA_DE_CONECTAR} className="ini-botao ini-botao-medio">
          {t("Conectar agora")}
        </Link>
      </div>
      <div className="ini-painel-acoes ini-so-computador">
        <Link href={`${ROTA_DE_CONECTAR}?forma=qr`} className="ini-botao ini-botao-medio">
          {t("Escanear o QR")}
        </Link>
        <Link href={ROTA_DE_CONECTAR} className="ini-botao ini-botao-medio ini-botao-claro">
          {t("Ver outras formas")}
        </Link>
      </div>
      <Mascote pose="festeja" />
    </>
  );
}

/**
 * Vai para a memória da empresa — o mesmo texto que IA › Memória edita depois, e que o
 * assistente lê em toda conversa. Linha deixada em branco não é gravada.
 */
function PrecosEHorarios({ esqueleto }: { esqueleto: string[] }) {
  const t = useT();
  const router = useRouter();
  const [texto, setTexto] = useState(() => esqueleto.map((l) => `${l}: `).join("\n"));
  const [erro, setErro] = useState(false);
  const [salvando, startTransition] = useTransition();
  const escrito = texto
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.endsWith(":"))
    .join("\n");

  return (
    <form
      className="ini-form"
      onSubmit={(e) => {
        e.preventDefault();
        setErro(false);
        startTransition(async () => {
          try {
            await apiClient.post("/api/v1/ai/memory", { content: escrito });
            router.refresh();
          } catch {
            setErro(true);
          }
        });
      }}
    >
      <label htmlFor="precos-e-horarios">{t("Complete o que souber. É com isto que ele responde quando perguntarem.")}</label>
      <textarea id="precos-e-horarios" className="ini-campo" value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={8000} rows={5} />
      {erro && (
        <p role="alert" className="ini-erro">
          {t("Não consegui salvar. Tente de novo em alguns segundos.")}
        </p>
      )}
      <div className="ini-painel-acoes">
        <button type="submit" className="ini-botao ini-botao-medio" disabled={salvando || escrito === ""}>
          {salvando ? t("Salvando...") : t("Salvar")}
        </button>
        <Link href="/app/ai/knowledge" className="ini-botao ini-botao-medio ini-botao-claro">
          {t("Tenho um arquivo ou uma lista")}
        </Link>
      </div>
    </form>
  );
}

function AtivarRespostas({ canal, publicado, telefoneExemplo, aoAbrir }: Pick<Props, "canal" | "publicado" | "telefoneExemplo"> & { aoAbrir: (id: IdDoPassoCurto) => void }) {
  const t = useT();
  const router = useRouter();
  const [falhou, setFalhou] = useState(false);
  const [ativando, startTransition] = useTransition();

  if (!canal) {
    return (
      <>
        <p>{t("Primeiro conecte o seu WhatsApp. Depois, aqui mesmo, você decide quando ele começa a responder.")}</p>
        <div className="ini-painel-acoes">
          <button type="button" className="ini-botao ini-botao-medio" onClick={() => aoAbrir("numero")}>
            {t("Conectar meu WhatsApp")}
          </button>
        </div>
      </>
    );
  }
  if (publicado) return <LigarAtendente canalId={canal.id} telefone={canal.telefone} telefoneExemplo={telefoneExemplo} />;
  return (
    <>
      <p>{t("Seu assistente ainda está em rascunho. Ative para ele poder responder por este número.")}</p>
      {falhou && (
        <p role="alert" className="ini-erro">
          {t("Não consegui ativar o agente daqui. Abra IA › Agentes para revisar e publicar.")}
        </p>
      )}
      <div className="ini-painel-acoes">
        <button
          type="button"
          className="ini-botao ini-botao-medio"
          disabled={ativando}
          onClick={() =>
            startTransition(async () => {
              const r = await ativarAgente();
              if (r.ok && (r.estado === "publicado" || r.estado === "ja_no_ar")) router.refresh();
              else setFalhou(true);
            })
          }
        >
          {ativando ? t("Ativando…") : t("Ativar meu assistente")}
        </button>
      </div>
    </>
  );
}

/** A primeira senha da conta, sem pedi-la duas vezes: ela pode ser vista antes de salvar. */
function CriarSenha({ email }: { email: string }) {
  const t = useT();
  const [senha, setSenha] = useState("");
  const [visivel, setVisivel] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, startTransition] = useTransition();

  return (
    <form
      className="ini-form"
      onSubmit={(e) => {
        e.preventDefault();
        setErro(null);
        startTransition(async () => {
          // Dando certo, a action redireciona para esta mesma tela, com o passo feito.
          const r = await updatePassword({ password: senha, password_confirm: senha });
          if (!r) return;
          const recusa = (r.details?.password as string[] | undefined)?.[0];
          setErro(recusa ? t(recusa) : t("Não consegui salvar. Tente de novo em alguns segundos."));
        });
      }}
    >
      <p>{t("Com ela você entra de qualquer aparelho, com {email}.").replace("{email}", () => email)}</p>
      <input type="email" name="email" autoComplete="username" value={email} readOnly hidden />
      <label className="ini-rotulo" htmlFor="nova-senha">
        {t("Sua senha")}
      </label>
      <div className="ini-senha">
        <input
          id="nova-senha"
          className="ini-campo"
          type={visivel ? "text" : "password"}
          autoComplete="new-password"
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
        />
        <button type="button" onClick={() => setVisivel((v) => !v)} aria-pressed={visivel}>
          {visivel ? t("Ocultar") : t("Mostrar")}
        </button>
      </div>
      <p className="ini-miudo">{t("6 ou mais caracteres")}</p>
      {erro && (
        <p role="alert" className="ini-erro">
          {erro}
        </p>
      )}
      <div className="ini-painel-acoes">
        <button type="submit" className="ini-botao ini-botao-medio" disabled={salvando || senha.length < MINIMO_DA_SENHA}>
          {salvando ? t("Salvando...") : t("Criar minha senha")}
        </button>
      </div>
    </form>
  );
}
