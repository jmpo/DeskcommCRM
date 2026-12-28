/** Fork: a linha "o que vende" em branco vale o ramo que a pessoa já escolheu no formulário do site. */
import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ estado: vi.fn(), gravar: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/app/actions/onboarding/_shared", () => {
  class OnboardingError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  }
  return {
    OnboardingError,
    requireOnboardingCtx: async (orgId: string) => ({ orgId, userId: "u" }),
    loadOnboardingState: h.estado,
    patchOnboardingState: h.gravar,
  };
});

import { OnboardingError } from "@/app/actions/onboarding/_shared";
import { acceptWelcome } from "@/app/actions/onboarding/acceptWelcome";

async function enviar(o_que_faz: string): Promise<unknown> {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ organization_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", display_name: "Tienda Ana", timezone: "America/Bogota", o_que_faz })) fd.set(k, v);
  await acceptWelcome(fd);
  return (h.gravar.mock.calls.at(-1)?.[1] as { welcome: { o_que_faz?: string } }).welcome.o_que_faz;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.estado.mockResolvedValue({ state: { cadastro: { ramo: "Comercio / Retail" } }, onboardedAt: null });
});

it("⭐ em branco vale o ramo do cadastro; escrita, vale a palavra dela", async () => {
  expect(await enviar("  ")).toBe("Comercio / Retail");
  expect(await enviar("Vestidos de fiesta")).toBe("Vestidos de fiesta");
});

it("sem ramo, ou sem conseguir lê-lo, o passo segue como sempre", async () => {
  h.estado.mockResolvedValue({ state: {}, onboardedAt: null });
  expect(await enviar("")).toBeUndefined();
  h.estado.mockRejectedValue(new OnboardingError("db_error", "fora do ar"));
  expect(await enviar("")).toBeUndefined();
});
