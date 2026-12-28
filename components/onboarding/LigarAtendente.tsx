"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";
import { aiAccessUpdateSchema } from "@/lib/ai/elegibilidade/pre-go-live";
import { apiClient } from "@/lib/api/client";
import { cn } from "@/lib/utils";

/**
 * O ÚLTIMO TOQUE (fork): todo número nasce em modo de teste, e a IA não responde a
 * ninguém até alguém abrir Conexões › Configurar acesso da IA. Aqui as duas saídas
 * ficam na mão de quem acabou de conectar — testar com o próprio celular, ou ligar
 * para os clientes. É a mesma rota do painel de Conexões, sem regra nova.
 *
 * `solto`: dentro da guia do início curto, que já dá a moldura e o título.
 */
export function LigarAtendente({ canalId, telefone, telefoneExemplo, solto = false }: { canalId: string; telefone: string | null; telefoneExemplo: string; solto?: boolean }) {
  const t = useT();
  const router = useRouter();
  const id = useId();
  const [numero, setNumero] = useState("");
  const [autorizado, setAutorizado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const doCanal = (telefone ?? "").replace(/\D/g, "");

  async function salvar(mode: "open" | "pre_go_live", novo?: string): Promise<boolean> {
    setOcupado(true);
    setErro(null);
    try {
      // A gravação substitui a lista inteira: lê antes, para não apagar quem já estava nela.
      const rota = `/api/v1/channel-sessions/${canalId}/ai-access`;
      const atual = await apiClient.get<{ data: { test_phone_numbers: string[] } }>(rota);
      const corpo = aiAccessUpdateSchema.safeParse({
        mode,
        test_phone_numbers: [...atual.data.test_phone_numbers, ...(novo ? [novo] : [])],
      });
      if (!corpo.success) {
        setErro(t("Escreva o número com o código do país, por exemplo {exemplo}.").replace("{exemplo}", () => telefoneExemplo));
        return false;
      }
      await apiClient.patch(rota, corpo.data);
      return true;
    } catch {
      setErro(t("Não consegui salvar. Tente de novo em alguns segundos."));
      return false;
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className={cn("w-full space-y-4 text-left", !solto && "rounded-lg border border-primary/60 bg-primary/5 p-4")} data-testid="ligar-atendente">
      <div className="space-y-1">
        {!solto && <p className="text-sm font-medium">{t("Falta um toque: ele ainda não responde aos seus clientes")}</p>}
        <p className="text-sm text-muted-foreground">{t("O número está conectado em modo de teste. Escolha com quem ele começa.")}</p>
      </div>
      {autorizado ? (
        <div className="space-y-2" role="status">
          <p className="text-sm">{t("Pronto. Agora mande um «Oi» desse celular para o número que você conectou e veja ele responder.")}</p>
          {doCanal && (
            <Button asChild size="sm" variant="outline" className="max-md:min-h-11">
              <a href={`https://wa.me/${doCanal}`} target="_blank" rel="noreferrer">
                {t("Abrir a conversa")}
              </a>
            </Button>
          )}
        </div>
      ) : (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void salvar("pre_go_live", numero.trim()).then(setAutorizado);
          }}
        >
          <Label htmlFor={id}>{t("Testar primeiro com outro celular")}</Label>
          <div className="flex flex-wrap gap-2">
            <Input
              id={id}
              type="tel"
              autoComplete="tel"
              required
              maxLength={32}
              value={numero}
              disabled={ocupado}
              placeholder={telefoneExemplo}
              className="min-w-0 flex-1 basis-48"
              onChange={(e) => {
                setNumero(e.target.value);
                setErro(null);
              }}
            />
            <Button type="submit" variant="outline" disabled={ocupado || numero.replace(/\D/g, "").length < 8} className="max-md:min-h-11">
              {t("Autorizar este número")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">{t("O seu pessoal ou o de alguém do time: não pode ser o mesmo número que você conectou.")}</p>
        </form>
      )}
      {erro && (
        <p role="alert" className="text-sm text-destructive">
          {erro}
        </p>
      )}
      <Button type="button" disabled={ocupado} onClick={() => setConfirmando(true)} className="h-auto min-h-11 w-full whitespace-normal py-2 sm:w-auto">
        {t("Colocar para atender todos os meus clientes")}
      </Button>
      <AlertDialog open={confirmando} onOpenChange={setConfirmando}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Ligar o atendente para todos?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Ele vai responder a toda pessoa que escrever para este número, inclusive conhecidos. Você pode pausar quando quiser, em Conexões.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Agora não")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                void salvar("open").then((foi) => {
                  if (!foi) return;
                  toast.success(t("Pronto: ele já responde aos seus clientes."));
                  router.refresh();
                })
              }
            >
              {t("Sim, ligar")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
