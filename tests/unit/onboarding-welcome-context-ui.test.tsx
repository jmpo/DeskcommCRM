import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ accept: vi.fn(), toast: vi.fn() }));
vi.mock("@/app/actions/onboarding/acceptWelcome", () => ({ acceptWelcome: f.accept }));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (text: string) => text }));
vi.mock("sonner", () => ({ toast: { error: f.toast } }));
import { WelcomeForm } from "@/app/onboarding/welcome/_form";

beforeEach(() => vi.clearAllMocks());

it.each([
  ["organization_changed", "A empresa ativa mudou. Recarregue a página antes de continuar."],
])(
  "envia o contexto exibido e explica %s sem descartar os dados digitados",
  async (error, message) => {
    const org = "11111111-1111-4111-8111-111111111111";
    f.accept.mockResolvedValue({ ok: false, error });
    const { container } = render(<WelcomeForm orgId={org} defaultOrgName="Empresa A" />);
    fireEvent.change(screen.getByLabelText("O que o seu negócio vende ou que serviço oferece?"), {
      target: { value: "Serviços de teste" },
    });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.submit(container.querySelector("form")!);
    await waitFor(() => expect(f.accept).toHaveBeenCalled());
    const submitted = f.accept.mock.calls[0]?.[0] as FormData;
    expect(submitted.get("organization_id")).toBe(org);
    expect(submitted.get("display_name")).toBe("Empresa A");
    await waitFor(() => expect(f.toast).toHaveBeenCalledWith(message));
    expect(screen.getByLabelText("O que o seu negócio vende ou que serviço oferece?")).toHaveValue("Serviços de teste");
  },
);

const PERGUNTA = "O que o seu negócio vende ou que serviço oferece?";
const ORG = "22222222-2222-4222-8222-222222222222";

it("⭐ quem veio do formulário do site só responde o que falta: nome, ramo e país chegam prontos", async () => {
  f.accept.mockResolvedValue(undefined);
  const { container } = render(
    <WelcomeForm orgId={ORG} defaultOrgName="Tienda Ana" fusoInicial="America/Argentina/Buenos_Aires" cadastro={{ ramo: "Comercio / Retail" }} />,
  );
  const resumo = screen.getByTestId("do-seu-cadastro");
  for (const dado of ["Tienda Ana", "Comercio / Retail", "Argentina"]) expect(resumo).toHaveTextContent(dado);
  expect(screen.getAllByRole("textbox"), "uma pergunta só").toEqual([screen.getByLabelText(PERGUNTA)]);
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.getByText(/Ao continuar, você aceita os/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Continuar" }), "o botão nunca nasce apagado").toBeEnabled();

  fireEvent.submit(container.querySelector("form")!);
  await waitFor(() => expect(f.accept).toHaveBeenCalled());
  const enviado = f.accept.mock.calls[0]?.[0] as FormData;
  expect(Object.fromEntries(enviado)).toMatchObject({
    display_name: "Tienda Ana", timezone: "America/Argentina/Buenos_Aires", organization_id: ORG, o_que_faz: "",
  });
});

it("«Mudar» abre os campos com o que já havia, e quem não veio do site vê a tela de sempre", () => {
  const { unmount } = render(<WelcomeForm orgId={ORG} defaultOrgName="Tienda Ana" fusoInicial="America/Bogota" cadastro={{}} />);
  fireEvent.click(screen.getByRole("button", { name: "Mudar" }));
  expect(screen.queryByTestId("do-seu-cadastro")).toBeNull();
  expect(screen.getByLabelText("Como se chama o seu negócio?")).toHaveValue("Tienda Ana");
  expect(screen.getByRole("combobox")).toHaveTextContent("Colômbia");
  unmount();

  render(<WelcomeForm orgId={ORG} defaultOrgName="Empresa A" fusoInicial="America/Bogota" />);
  expect(screen.queryByTestId("do-seu-cadastro")).toBeNull();
  expect(screen.getByLabelText("Como se chama o seu negócio?")).toBeVisible();
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  expect(screen.queryByText(/Ao continuar, você aceita os/)).toBeNull();
});
