"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { useT } from "@/hooks/i18n/useT";

import Link from "next/link";

import { LigarAtendente } from "@/components/onboarding/LigarAtendente";
import { Button } from "@/components/ui/button";
import { finishOnboarding } from "@/app/actions/onboarding/finishOnboarding";
import type { ItemDoResumo } from "@/lib/onboarding/passos";
import type { PecaDoSistema } from "@/lib/onboarding/o-que-mais-existe";

export function DoneClient({
  itens,
  pecas,
  noAr,
  semNumero = false,
  aLigar = null,
  linkDoTelefone = "/onboarding/connect-whatsapp",
}: {
  itens: ItemDoResumo[];
  pecas: PecaDoSistema[];
  /**
   * Existe ao menos um agente PUBLICADO nesta organização (não-arquivado, com
   * `published_version_id`)? É a página que lê o banco e passa — este componente
   * é cliente e não tem como perguntar sem um fetch que faria a tela piscar.
   */
  noAr: boolean;
  /** Nenhum número conectado: o fim do wizard oferece voltar ao telefone. */
  semNumero?: boolean;
  /** O número conectado que ainda está em modo de teste: dá para ligar daqui mesmo. */
  aLigar?: { canalId: string; telefone: string | null; telefoneExemplo: string } | null;
  /** Para onde o botão "Conectar WhatsApp" leva (o passo do telefone). */
  linkDoTelefone?: string;
}) {
  const t = useT();
  const [pending, startTransition] = useTransition();
  const pendentes = itens.filter((i) => !i.feito);
  /**
   * O passo da IA ficou de fora (pulado ou nunca feito)? Sem ele não há
   * atendente treinado, e a frase antiga dizia "já está de pé" do mesmo jeito.
   */
  const semIa = itens.some((i) => i.segmento === "setup-ai" && !i.feito);

  /**
   * A CONCORDÂNCIA COM A REALIDADE.
   *
   * O fim do wizard era uma frase fixa: "Tudo pronto! Seu funcionário já está
   * de pé" — dita também para quem pulou o passo da IA e para quem ficou com o
   * atendente em rascunho. O wizard prometia o que não tinha entregue, e a
   * pessoa só descobria isso no primeiro cliente que ninguém respondeu.
   *
   * O que decide é o BANCO (`noAr`), não a contagem de pendências: publicar é
   * o que coloca o atendente no ar, e pular um passo que não depende da IA
   * (telefone, equipe) não tira ninguém do ar.
   */
  const titulo = noAr && !aLigar ? t("Tudo pronto!") : t("Quase lá!");
  const resumo = !noAr
    ? semIa
      ? t("O passo da IA ficou para depois: ele ainda não foi treinado nem colocado no ar.")
      : semNumero
        ? t("Ele já foi treinado. Falta o número: conecte o WhatsApp e ele começa a atender.")
        : t("Ele já foi treinado, mas o atendimento ainda não foi publicado — ele segue em rascunho.")
    : aLigar
      ? t("Seu atendente está treinado e o seu número está conectado. Falta escolher com quem ele começa.")
      : pendentes.length === 0
      ? t("Seu funcionário está montado. Daqui em diante é só acompanhar.")
      : t("Seu funcionário já está de pé. O que ficou para depois continua te esperando.");

  return (
    <div className="space-y-6 rounded-lg border bg-background p-6">
      <div className="space-y-1 text-center">
        <h2 className="text-2xl font-semibold tracking-tight">{titulo}</h2>
        <p className="text-sm text-muted-foreground">{resumo}</p>
      </div>

      {semNumero && (
        <div
          data-testid="falta-o-numero"
          className="mx-auto flex max-w-sm flex-col items-center gap-2 rounded-md border border-amber-300/60 bg-amber-50 p-4 text-center dark:border-amber-500/30 dark:bg-amber-950/20"
        >
          <p className="text-sm">
            {t("Sem número, nenhuma conversa chega até ele. Leva poucos minutos.")}
          </p>
          <Button asChild className="w-full sm:w-auto">
            <Link href={linkDoTelefone}>{t("Conectar WhatsApp")}</Link>
          </Button>
        </div>
      )}

      {aLigar && (
        <div className="mx-auto max-w-lg">
          <LigarAtendente {...aLigar} />
        </div>
      )}

      <ul className="mx-auto max-w-sm space-y-2 text-left text-sm">
        {itens.map((it) => (
          <li key={it.segmento} className="flex items-center gap-2">
            <span
              aria-hidden
              className={
                "inline-block h-2 w-2 rounded-full " +
                (it.feito ? "bg-emerald-500" : "bg-muted-foreground/30")
              }
            />
            <span className={it.feito ? "" : "text-muted-foreground"}>
              {t(it.rotulo)}
              {/*
                "Pulado" é escolha da pessoa; "ainda não" é o que ela não
                chegou a fazer. Antes tudo que não estivesse feito virava
                "(pulado)", inclusive passo que a instalação nunca ofereceu —
                o wizard cobrando o que ninguém pediu.
              */}
              {it.pulado ? ` (${t("você pulou")})` : it.feito ? "" : ` (${t("ainda não")})`}
            </span>
          </li>
        ))}
      </ul>

      {/*
        ANTES do que é só leitura: no celular o botão ficava embaixo de sete cartões, e
        em 26/12/2026 as duas pessoas que chegaram ao fim do teste grátis não o viram
        ("Agora o que faço?"). Sem este toque a empresa segue presa no wizard.
      */}
      <div className="mx-auto max-w-sm">
        <Button
          type="button"
          size="lg"
          className="w-full"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const res = await finishOnboarding();
              if (res && !res.ok) toast.error(`${t("Falha:")} ${res.error}`);
            })
          }
        >
          {pending ? t("Finalizando...") : t("Começar a usar")}
        </Button>
      </div>

      {/*
        O wizard acabava aqui, com um botão que entregava a pessoa numa caixa de
        conversas vazia. Ela tinha acabado de montar um funcionário e não fazia
        ideia de que existe um lugar onde ele pede ajuda, outro que mostra quem
        esfriou, outro onde ele propõe as próprias melhorias. Descobrir isso
        ficava por conta da curiosidade — e quase ninguém volta para explorar
        menu.
      */}
      <section className="space-y-3 border-t pt-6">
        <div>
          <h3 className="text-sm font-medium">{t("O que mais tem aqui")}</h3>
          <p className="text-xs text-muted-foreground">
            {t("Você não precisa mexer em nada disso agora. É só para saber que existe.")}
          </p>
        </div>
        {/*
          Cada peça abre e mostra COMO funciona, em passos. Uma frase basta para
          dizer que a peça existe; não basta para o follow-up, que é a peça mais
          técnica do produto e a que mais assusta pelo nome — quem lê "volta a
          falar com quem sumiu" sem saber que o retorno PARA quando o cliente
          responde imagina um robô perseguindo cliente, e desliga justamente o
          que mais recupera venda.

          Fechado por padrão: quem acabou de montar o funcionário não precisa ler
          seis tutoriais agora. O que ele precisa é saber que a explicação existe
          e está a um clique.
        */}
        <ul className="grid gap-2 sm:grid-cols-2">
          {pecas.map((p) => (
            <li key={p.href} className="rounded-md border p-3">
              {/* Sem link: até "Começar a usar", qualquer tela do app devolve a pessoa para cá. */}
              <span className="text-sm font-medium">{t(p.comoChamar)}</span>
              <span className="ml-1 text-xs text-muted-foreground">({t(p.label)})</span>
              <p className="mt-1 text-xs text-muted-foreground">{t(p.porQue)}</p>

              <details className="group mt-2">
                <summary className="cursor-pointer list-none text-xs text-muted-foreground underline underline-offset-2">
                  {t("Como funciona")}
                </summary>
                <ol className="mt-2 space-y-1.5">
                  {p.comoFunciona.map((passo, i) => (
                    <li key={passo} className="flex gap-2 text-xs text-muted-foreground">
                      <span
                        aria-hidden
                        className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[10px]"
                      >
                        {i + 1}
                      </span>
                      <span>{t(passo)}</span>
                    </li>
                  ))}
                </ol>
              </details>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
