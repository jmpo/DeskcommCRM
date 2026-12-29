"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useTelefoneExemplo } from "@/hooks/contacts/useTelefoneExemplo";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { DIAS_EXTRAS_MAXIMO } from "@/lib/cobranca/vocabulario";
import type { FunilOferecido } from "@/lib/cobranca/funis-de-quem-administra";

const NENHUM = "nenhum";

/** Uma conta de teste parada, já com o texto das datas. */
export interface ContaParada {
  id: string;
  nome: string;
  desde: string;
  passo: string | null;
  excluiEm: string;
  avisadaEm: string | null;
  silencio: boolean;
}

/** Fork: recuperar quem parou no meio do teste grátis. `lib/cobranca/recuperacao-do-teste.ts`. */
export function RecuperacaoDoTeste({
  atual,
  funis,
  paradas,
}: {
  atual: { emails: boolean; funilId: string | null; whatsapp: string | null; diasExtras: number; exclusao: boolean };
  funis: FunilOferecido[];
  /** `null` = não deu para ler. */
  paradas: ContaParada[] | null;
}) {
  const t = useT();
  const router = useRouter();
  const [emails, setEmails] = useState(atual.emails);
  const [funil, setFunil] = useState(atual.funilId ?? NENHUM);
  const [whatsapp, setWhatsapp] = useState(atual.whatsapp ? `+${atual.whatsapp}` : "");
  const [dias, setDias] = useState(String(atual.diasExtras));
  const [exclusao, setExclusao] = useState(atual.exclusao);
  const exemplo = useTelefoneExemplo();
  const [ocupado, setOcupado] = useState(false);
  // O funil pode ser de uma empresa que esta pessoa não administra: aparece, para salvar não o apagar.
  const deOutraPessoa = atual.funilId !== null && !funis.some((f) => f.id === atual.funilId);

  async function salvar() {
    setOcupado(true);
    try {
      await apiClient.patch("/api/v1/admin/cobranca/recuperacao", { emails, funil_id: funil === NENHUM ? null : funil, whatsapp, dias_extras: Number(dias) || 0, exclusao });
      toast.success(t("Recuperação salva."));
      router.refresh();
    } catch (e) {
      showApiError(e);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Card className="max-w-2xl space-y-5 p-6">
      <div className="space-y-1">
        <h2 className="text-base font-semibold">{t("Quem parou no meio do teste grátis")}</h2>
        <p className="text-sm text-muted-foreground">{t("Ajuda a pessoa a dar o próximo passo e mostra a você onde cada uma parou.")}</p>
      </div>
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <Label htmlFor="ajuda-do-teste">{t("E-mails de ajuda")}</Label>
          <p className="text-xs text-muted-foreground">
            {t("Até três e-mails com o passo que falta: entrar, contar o que vende, conectar o WhatsApp ou ativar as respostas. No máximo um por dia, das 9 às 19 h da empresa. Para quando o atendente começa a responder.")}
          </p>
        </div>
        <Switch id="ajuda-do-teste" checked={emails} onCheckedChange={setEmails} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="funil-do-teste">{t("Funil que acompanha cada teste")}</Label>
        <Select value={funil} onValueChange={setFunil}>
          <SelectTrigger id="funil-do-teste" className="w-full sm:w-80">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NENHUM}>{t("Nenhum")}</SelectItem>
            {deOutraPessoa && atual.funilId && <SelectItem value={atual.funilId}>{t("Funil de outra empresa")}</SelectItem>}
            {funis.map((f) => (
              <SelectItem key={f.id} value={f.id}>
                {`${f.empresa} · ${f.nome}`}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">
          {t("O negócio de quem veio do seu site anda sozinho, de hora em hora: entrou, conectou o WhatsApp, atendendo, por vencer, cliente ou perdido.")}
        </p>
      </div>
      <div className="space-y-1">
        <Label htmlFor="ajuda-whatsapp">{t("WhatsApp de ajuda")}</Label>
        <Input
          id="ajuda-whatsapp"
          type="tel"
          maxLength={32}
          value={whatsapp}
          onChange={(e) => setWhatsapp(e.target.value)}
          placeholder={exemplo}
          className="sm:w-80"
        />
        <p className="text-xs text-muted-foreground">
          {t("Aparece em todos os passos do início e nos e-mails de ajuda, com a mensagem já escrita: a empresa e o passo em que a pessoa parou. Vazio, não aparece.")}
        </p>
      </div>
      <div className="space-y-1">
        <Label htmlFor="dias-extras">{t("Dias a mais para quem não conectou")}</Label>
        <Input
          id="dias-extras"
          type="number"
          inputMode="numeric"
          min={0}
          max={DIAS_EXTRAS_MAXIMO}
          value={dias}
          onChange={(e) => setDias(e.target.value)}
          className="w-24"
        />
        <p className="text-xs text-muted-foreground">
          {t("Quem chega ao último dia do teste sem ter conectado o WhatsApp ganha estes dias, uma vez só, e recebe um e-mail avisando. Zero, ninguém ganha.")}
        </p>
      </div>
      <div className="space-y-3 border-t pt-5">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <Label htmlFor="exclusao-do-teste">{t("Apagar as contas de teste abandonadas")}</Label>
            <p className="text-xs text-muted-foreground">
              {t("Trinta dias depois da suspensão, a conta que nunca pagou é apagada com tudo o que guarda, e não dá para desfazer. Sete dias antes, a pessoa recebe um e-mail. Se ela entrar ou escrever para você, os trinta dias recomeçam. O negócio continua no seu funil. Desligado, nada é apagado: você só vê a lista.")}
            </p>
          </div>
          <Switch id="exclusao-do-teste" checked={exclusao} onCheckedChange={setExclusao} />
        </div>
        {paradas === null ? (
          <p className="text-sm text-error-fg">{t("Não foi possível ler as contas paradas. Recarregue a página.")}</p>
        ) : paradas.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("Nenhuma conta de teste parada por enquanto.")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">{t("Empresa")}</th>
                  <th className="pr-4 font-medium">{t("Parada desde")}</th>
                  <th className="pr-4 font-medium">{t("Onde parou")}</th>
                  <th className="pr-4 font-medium">{t(atual.exclusao ? "Será apagada em" : "Seria apagada em")}</th>
                  <th className="font-medium">{t("Aviso")}</th>
                </tr>
              </thead>
              <tbody>
                {paradas.map((c) => (
                  <tr key={c.id} className="border-t">
                    <td className="py-2 pr-4">
                      <Link href={`/admin/tenants/${c.id}`} className="underline">{c.nome}</Link>
                    </td>
                    <td className="pr-4">{c.desde}</td>
                    <td className="pr-4">{c.passo ? t(c.passo) : "—"}</td>
                    <td className="pr-4">{c.excluiEm}</td>
                    <td>{c.silencio ? t("Pediu para não receber mais nada") : (c.avisadaEm ?? t("Ainda não"))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Button disabled={ocupado} onClick={() => void salvar()}>
        {t("Salvar recuperação")}
      </Button>
    </Card>
  );
}
