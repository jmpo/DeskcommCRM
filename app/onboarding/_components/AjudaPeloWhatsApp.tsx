"use client";

import { usePathname } from "next/navigation";

import { useT } from "@/hooks/i18n/useT";
import { linkDeAjuda } from "@/lib/onboarding/link-de-ajuda";
import { ChatCircle } from "@/lib/ui/icons";

/** "Travou?" em todos os passos, com a mensagem já escrita: quem atende sabe a empresa e o passo. */
export function AjudaPeloWhatsApp({
  numero,
  empresa,
  passos,
}: {
  numero: string;
  empresa: string;
  passos: { segmento: string; rotulo: string }[];
}) {
  const t = useT();
  const pathname = usePathname() ?? "";
  const passo = passos.find((p) => pathname.includes(`/${p.segmento}`))?.rotulo;
  const mensagem = passo
    ? t("Olá! Estou configurando a minha conta ({empresa}) e parei em «{passo}». Pode me ajudar?")
        .replace("{empresa}", () => empresa)
        .replace("{passo}", () => t(passo))
    : t("Olá! Estou configurando a minha conta ({empresa}). Pode me ajudar?").replace("{empresa}", () => empresa);
  return (
    <p className="pb-1 text-center text-xs text-muted-foreground">
      <a
        href={linkDeAjuda(numero, mensagem)}
        target="_blank"
        rel="noreferrer"
        data-testid="ajuda-pelo-whatsapp"
        className="inline-flex min-h-9 items-center gap-1.5 font-medium text-foreground underline underline-offset-4"
      >
        <ChatCircle aria-hidden className="h-4 w-4" />
        {t("Travou em algum passo? Fale com a gente no WhatsApp")}
      </a>
    </p>
  );
}
