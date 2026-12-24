import { expect, it } from "vitest";

import { perfilDoPais } from "@/lib/legal/perfil-do-pais";

import { telefoneDeExemplo } from "./telefone-de-exemplo";

it("⭐ o exemplo tem o código do país de quem se cadastrou", () => {
  expect(telefoneDeExemplo("CO")).toMatch(/^\+57 /);
  expect(telefoneDeExemplo("py")).toMatch(/^\+595 /);
  expect(telefoneDeExemplo("AR")).toMatch(/^\+54 /);
});

it("país com perfil usa o do perfil; vazio ou desconhecido, o padrão, sem lançar", () => {
  expect(telefoneDeExemplo("PT")).toBe(perfilDoPais("PT").telefoneExemplo);
  for (const p of [null, "", "ZZ"]) expect(telefoneDeExemplo(p)).toBe(perfilDoPais(null).telefoneExemplo);
});
