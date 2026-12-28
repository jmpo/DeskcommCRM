"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useT } from "@/hooks/i18n/useT";
import { formatarDolaresPorMilhao } from "@/lib/ai/catalogo/preco-do-modelo";
import { apiClient } from "@/lib/api/client";
import { useIdioma } from "@/lib/i18n/IdiomaProvider";

export interface ModeloOferecido {
  id: string;
  nome: string;
  entrada: number | null;
  saida: number | null;
}

/** Fork: quais modelos os clientes podem usar com a chave da instalação. `lib/cobranca/modelos-do-plano.ts`. */
export function ModelosDoPlano({ modelos, atuais }: { modelos: ModeloOferecido[]; atuais: string[] }) {
  const t = useT();
  const idioma = useIdioma();
  const router = useRouter();
  const [marcados, setMarcados] = useState<ReadonlySet<string>>(new Set(atuais));
  const [ocupado, setOcupado] = useState(false);
  // Um modelo já liberado que saiu do catálogo continua à vista: salvar não pode apagá-lo calado.
  const foraDoCatalogo = atuais.filter((id) => !modelos.some((m) => m.id === id));
  const linhas: ModeloOferecido[] = [...foraDoCatalogo.map((id) => ({ id, nome: id, entrada: null, saida: null })), ...modelos];
  const preco = (v: number | null) => formatarDolaresPorMilhao(v, idioma) ?? "—";

  function marcar(id: string, sim: boolean) {
    const novo = new Set(marcados);
    if (sim) novo.add(id);
    else novo.delete(id);
    setMarcados(novo);
  }

  async function salvar() {
    setOcupado(true);
    try {
      await apiClient.patch("/api/v1/admin/cobranca/modelos", { modelos: [...marcados] });
      toast.success(t("Modelos salvos."));
      router.refresh();
    } catch (e) {
      showApiError(e);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Card className="max-w-2xl space-y-4 p-6">
      <div className="space-y-1">
        <h2 className="text-base font-semibold">{t("Modelos de IA incluídos nos planos")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("Seus clientes só podem trocar o atendente para um destes modelos, que a sua chave paga. Para usar outro, eles cadastram a própria chave.")}
        </p>
        <p className="text-sm font-medium" data-testid="modelos-do-plano-estado">
          {marcados.size === 0 ? t("Nenhum marcado: os clientes podem usar qualquer modelo com a sua chave.") : t("{n} marcados").replace("{n}", String(marcados.size))}
        </p>
      </div>
      <ul className="max-h-80 space-y-1 overflow-y-auto rounded-md border p-2">
        {linhas.map((m) => (
          <li key={m.id}>
            <label className="flex cursor-pointer items-center gap-3 rounded-sm px-2 py-1.5 text-sm hover:bg-accent">
              <input type="checkbox" className="size-4 shrink-0" checked={marcados.has(m.id)} onChange={(e) => marcar(m.id, e.target.checked)} />
              <span className="min-w-0 flex-1 truncate">{m.nome}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{`${preco(m.entrada)} · ${preco(m.saida)}`}</span>
            </label>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        {t("Preço de entrada e de saída por 1 milhão de tokens. O que já está em uso continua funcionando, e o modelo padrão de cada empresa vale sempre.")}
      </p>
      <Button disabled={ocupado} onClick={() => void salvar()}>{t("Salvar modelos")}</Button>
    </Card>
  );
}
