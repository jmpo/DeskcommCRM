import { expect, it } from "vitest";

import { perfilDoPais } from "@/lib/legal/perfil-do-pais";

import { telefoneDeExemplo } from "./telefone-de-exemplo";

it("⭐ o cadastro só grava o fuso: o exemplo tem o código do país dele", () => {
  expect(telefoneDeExemplo({ country: null, timezone: "America/Bogota" })).toMatch(/^\+57 /);
  expect(telefoneDeExemplo({ country: null, timezone: "America/Asuncion" })).toMatch(/^\+595 /);
  expect(telefoneDeExemplo({ country: null, timezone: "America/Argentina/Buenos_Aires" })).toMatch(/^\+54 /);
});

it("o país gravado vence o fuso; país com perfil usa o do perfil", () => {
  expect(telefoneDeExemplo({ country: "ar", timezone: "America/Bogota" })).toMatch(/^\+54 /);
  expect(telefoneDeExemplo({ country: "PT", timezone: null })).toBe(perfilDoPais("PT").telefoneExemplo);
});

it("sem país nem fuso conhecido: o padrão, sem lançar", () => {
  for (const o of [{}, { country: "", timezone: "Marte/Base" }, { country: "ZZ" }]) expect(telefoneDeExemplo(o)).toBe(perfilDoPais(null).telefoneExemplo);
});
