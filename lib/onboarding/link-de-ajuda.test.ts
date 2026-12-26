import { expect, it } from "vitest";

import { linkDeAjuda, numeroDeAjuda } from "./link-de-ajuda";

it("o número vira só dígitos com o código do país; o que o wa.me não abre vira nulo", () => {
  expect(numeroDeAjuda("+595 974 000-111")).toBe("595974000111");
  for (const ruim of [null, "", "0974 000 111", "12345", "+595 974 000 111 000 111"]) expect(numeroDeAjuda(ruim)).toBeNull();
});

it("a mensagem chega inteira, com acento e nome com &", () => {
  const url = new URL(linkDeAjuda("595974000111", "¿Me ayuda? (Pan & Café)"));
  expect(url.origin + url.pathname).toBe("https://wa.me/595974000111");
  expect(url.searchParams.get("text")).toBe("¿Me ayuda? (Pan & Café)");
});
