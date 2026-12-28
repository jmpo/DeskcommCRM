"use client";

import { useT } from "@/hooks/i18n/useT";
import { MINIMO_DA_SENHA } from "@/lib/auth/schemas";

/**
 * O único requisito da senha, dito antes de a pessoa enviar. A barra de força
 * saiu junto com a exigência de número e símbolo: "Fraca" em vermelho numa senha
 * que o sistema aceita só faz a pessoa desistir.
 *
 * O número do rótulo fica por extenso porque é chave de tradução; o teste deste
 * componente falha se ele deixar de acompanhar o MINIMO_DA_SENHA.
 */
export function PasswordStrength({ password }: { password: string }) {
  const t = useT();
  const cumpre = password.length >= MINIMO_DA_SENHA;

  return (
    <p
      className={`pt-1 text-xs ${cumpre ? "text-success-fg" : "text-muted-foreground"}`}
      aria-live="polite"
      data-testid="password-minimum"
      data-cumprido={cumpre}
    >
      <span aria-hidden>{cumpre ? "✓" : "•"}</span> {t("6 ou mais caracteres")}
    </p>
  );
}
