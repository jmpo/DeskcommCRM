"use client";

/** O caminho deste cliente, passo a passo: onde parou e o que preencheu em cada um (fork, `GET /api/v1/admin/tenants/[id]/inicio`). */
import { useQuery } from "@tanstack/react-query";
import { Fragment } from "react";

import type { InicioDoCliente as Inicio } from "@/app/api/v1/admin/tenants/[id]/inicio/route";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";

const ESTADO = {
  feito: { rotulo: "Feito", variant: "success" },
  pulado: { rotulo: "Pulou", variant: "warning" },
  falta: { rotulo: "Falta", variant: "neutral" },
} as const;

export function InicioDoCliente({ organizationId }: { organizationId: string }) {
  const t = useT();
  const idioma = useTagDeIdioma();
  const { data, isLoading, isError } = useQuery({
    queryKey: ["admin", "tenant", organizationId, "inicio"] as const,
    queryFn: () => apiClient.get<{ data: Inicio }>(`/api/v1/admin/tenants/${organizationId}/inicio`),
    staleTime: 30_000,
  });
  if (isLoading) return <Skeleton className="h-40 w-full rounded-lg" />;
  const inicio = data?.data;

  return (
    <section className="rounded-lg border bg-card p-5" aria-labelledby="inicio-do-cliente">
      <h2 id="inicio-do-cliente" className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        {t("Onde o cliente parou")}
      </h2>
      {isError || !inicio ? (
        <p className="text-sm text-destructive" role="alert">
          {t("Não foi possível ler o início desta empresa.")}
        </p>
      ) : (
        <div className="space-y-4">
          <div>
            <p className="text-lg font-semibold">{t(inicio.falta ?? "Já atende clientes")}</p>
            <p className="text-sm text-muted-foreground">
              {inicio.ultimo_acesso
                ? t("Último acesso: {data}").replace("{data}", new Intl.DateTimeFormat(idioma, { dateStyle: "short", timeStyle: "short" }).format(new Date(inicio.ultimo_acesso)))
                : t("Nunca entrou")}
            </p>
            {inicio.gravacoes && inicio.ultimo_acesso && (
              <a href={inicio.gravacoes} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm font-medium underline underline-offset-4">
                {t("Assistir às gravações do início")}
              </a>
            )}
          </div>
          <ol>
            {inicio.passos.map((p, i) => (
              <li key={p.rotulo} className="border-t py-3">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-medium">
                    {i + 1}. {t(p.rotulo)}
                  </span>
                  <Badge variant={ESTADO[p.estado].variant}>{t(ESTADO[p.estado].rotulo)}</Badge>
                </div>
                {p.dados.length > 0 && (
                  <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[12rem_1fr]">
                    {p.dados.map((d, j) => (
                      <Fragment key={`${d.rotulo}-${j}`}>
                        <dt className="text-muted-foreground">{t(d.rotulo)}</dt>
                        <dd className="mb-1 min-w-0 whitespace-pre-line break-words sm:mb-0">{d.traduzir ? t(d.valor) : d.valor}</dd>
                      </Fragment>
                    ))}
                  </dl>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
