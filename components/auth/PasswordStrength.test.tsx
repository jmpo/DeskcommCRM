import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MINIMO_DA_SENHA, senhaForteSchema } from "@/lib/auth/schemas";

import { PasswordStrength } from "./PasswordStrength";

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (value: string) => value }));

const senhaCom = (tamanho: number) => "panaderialaespiga".slice(0, tamanho);

describe("PasswordStrength", () => {
  it("mostra o mesmo mínimo que a validação exige", () => {
    render(<PasswordStrength password="" />);
    expect(screen.getByText(`${MINIMO_DA_SENHA} ou mais caracteres`)).toBeInTheDocument();
  });

  it.each([MINIMO_DA_SENHA - 1, MINIMO_DA_SENHA])(
    "com %i caracteres, a marca concorda com o que o formulário aceita",
    (tamanho) => {
      const senha = senhaCom(tamanho);
      render(<PasswordStrength password={senha} />);
      expect(screen.getByTestId("password-minimum")).toHaveAttribute(
        "data-cumprido",
        String(senhaForteSchema.safeParse(senha).success),
      );
    },
  );

  it("não pede letra, número nem símbolo", () => {
    render(<PasswordStrength password="chipas" />);
    expect(screen.queryByText(/letra|número|símbolo/)).toBeNull();
  });
});
