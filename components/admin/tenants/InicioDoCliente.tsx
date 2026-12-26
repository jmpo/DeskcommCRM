"use client";

/** Onde este cliente parou no início e o que já preencheu (fork, `GET /api/v1/admin/tenants/[id]/inicio`). */
import { useQuery } from "@tanstack/react-query";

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
          </div>
          <ol className="grid gap-x-6 sm:grid-cols-2">
            {inicio.passos.map((p) => (
              <li key={p.rotulo} className="flex items-center justify-between gap-3 border-b py-2 text-sm">
                <span>{t(p.rotulo)}</span>
                <Badge variant={ESTADO[p.estado].variant}>{t(ESTADO[p.estado].rotulo)}</Badge>
              </li>
            ))}
          </ol>
          {inicio.respostas.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("Ainda não preencheu nada.")}</p>
          ) : (
            <dl className="space-y-2 text-sm">
              {inicio.respostas.map((r) => (
                <div key={r.rotulo} className="flex flex-wrap gap-x-2">
                  <dt className="text-muted-foreground">{t(r.rotulo)}:</dt>
                  <dd className="min-w-0 break-words font-medium">{r.traduzir ? t(r.valor) : r.valor}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
    </section>
  );
}
