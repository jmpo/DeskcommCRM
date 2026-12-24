import { PAIS_DO_FUSO } from "@/lib/auth/perfil-da-empresa-nova";
import { PERFIS_DO_PAIS, perfilDoPais } from "@/lib/legal/perfil-do-pais";

/** Países do formulário do site que não têm perfil próprio. Números de exemplo, não de gente. */
const EXEMPLOS: Record<string, string> = {
  AR: "+54 9 11 2345 6789",
  BO: "+591 71234567",
  CL: "+56 9 6123 4567",
  CO: "+57 321 123 4567",
  CR: "+506 8312 3456",
  DO: "+1 809 234 5678",
  EC: "+593 99 123 4567",
  ES: "+34 612 34 56 78",
  GT: "+502 5123 4567",
  HN: "+504 9123 4567",
  MX: "+52 222 123 4567",
  NI: "+505 8123 4567",
  PA: "+507 6123 4567",
  PE: "+51 912 345 678",
  PR: "+1 787 234 5678",
  PY: "+595 961 456 789",
  SV: "+503 7012 3456",
  US: "+1 201 555 0123",
  UY: "+598 94 231 234",
  VE: "+58 412 123 4567",
};

/**
 * O telefone de exemplo do início. Só alguns países têm perfil, e os demais caíam no
 * brasileiro: quem se cadastra na Colômbia via «+55» no campo do próprio número.
 * O cadastro grava o fuso e não o país (`organizations.country` fica nulo), então o
 * fuso responde quando o país falta.
 */
export function telefoneDeExemplo(org: { country?: string | null; timezone?: string | null }): string {
  const pais = org.country?.trim() || PAIS_DO_FUSO[org.timezone ?? ""];
  const codigo = (pais ?? "").toUpperCase();
  return (PERFIS_DO_PAIS[codigo] ? undefined : EXEMPLOS[codigo]) ?? perfilDoPais(pais).telefoneExemplo;
}
