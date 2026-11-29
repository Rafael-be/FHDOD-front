import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { HomeSurveysPage } from "./HomeSurveysPage";
import { PublicHomeSurveyPage } from "./PublicHomeSurveyPage";
import { homeSurveysService } from "./homeSurveys";
import { sectorsService } from "../sectors/sectors";
import { ApiError } from "../../services/http";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = ""; });

async function render(element: React.ReactNode) {
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host);
  await act(async () => { root.render(element); });
  return { host, close: async () => { await act(async () => root.unmount()); } };
}

it("creates a campaign from published questions and keeps generated links unsent", async () => {
  vi.spyOn(sectorsService, "list").mockResolvedValue([{ id: 2, code: "INT", name: "Internação", deletedAt: null }]);
  vi.spyOn(homeSurveysService, "campaigns").mockResolvedValue([]);
  vi.spyOn(homeSurveysService, "currentForm").mockResolvedValue({ sectorId: 2, sectorName: "Internação", formVersionId: 8, questions: [
    { questionId: 10, questionVersionId: 4, text: "Atendimento", position: 1, isNps: false, questionKind: "standard" },
    { questionId: 11, questionVersionId: 5, text: "Indicação", position: 2, isNps: true, questionKind: "standard" },
  ] });
  const campaign = { id: "c", name: "Alta", sectorIds: [2], createdAt: "2050-01-01T00:00:00Z" };
  const create = vi.spyOn(homeSurveysService, "createCampaign").mockResolvedValue(campaign);
  vi.spyOn(homeSurveysService, "campaign").mockResolvedValue({ ...campaign, questions: [] });
  vi.spyOn(homeSurveysService, "invites").mockResolvedValue([]);
  vi.spyOn(homeSurveysService, "statistics").mockResolvedValue({ campaignId: "c", sectorId: null, counts: { generated: 0, sent: 0, awaiting: 0, responded: 0, expired: 0, revoked: 0, responseRate: null }, bySector: [], distribution: [], evolution: [] });
  const { host, close } = await render(<HomeSurveysPage />);
  try {
    const name = host.querySelector<HTMLInputElement>('input[maxlength="160"]')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Alta"); name.dispatchEvent(new Event("input", { bubbles: true })); });
    await act(async () => { host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(); });
    await act(async () => { [...host.querySelectorAll("button")].find(button => button.textContent === "Carregar perguntas publicadas")!.click(); });
    await act(async () => { [...host.querySelectorAll("button")].find(button => button.textContent === "Criar campanha")!.click(); });
    expect(create).toHaveBeenCalledWith({ name: "Alta", sectorIds: [2], questions: [
      { sectorId: 2, questionId: 10, questionVersionId: 4 }, { sectorId: 2, questionId: 11, questionVersionId: 5 },
    ] });
    expect(host.textContent).toContain("Gerar ou copiar um link não inicia a validade");
  } finally { await close(); }
});

it("submits the public form once and shows a clear expired-link message", async () => {
  const form = vi.spyOn(homeSurveysService, "publicForm").mockResolvedValueOnce({ campaignName: "Alta", expiresAt: "2050-01-03T00:00:00Z", questions: [
    { id: 7, sectorId: 2, sectorName: "Internação", formVersionId: 8, questionId: 10, questionVersionId: 4, text: "Atendimento", position: 1, isNps: false, questionKind: "standard" },
  ] }).mockRejectedValueOnce(new ApiError("Expired", 410, "INVITE_EXPIRED"));
  const submit = vi.spyOn(homeSurveysService, "submit").mockResolvedValue({ status: "responded", completedAt: "2050-01-02T00:00:00Z" });
  const first = await render(<PublicHomeSurveyPage token="link" />);
  try {
    await act(async () => { first.host.querySelector<HTMLInputElement>('input[type="radio"][value="5"]')!.click(); });
    await act(async () => { first.host.querySelector<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(submit).toHaveBeenCalledWith("link", [{ questionId: 7, status: "answered", score: 5 }]);
    expect(first.host.textContent).toContain("Obrigado pela sua participação");
    expect(first.host.querySelector("form")).toBeNull();
  } finally { await first.close(); }
  const second = await render(<PublicHomeSurveyPage token="expired" />);
  try { expect(second.host.textContent).toContain("O prazo de 48 horas deste link terminou"); expect(second.host.querySelector("form")).toBeNull(); }
  finally { await second.close(); }
  expect(form).toHaveBeenCalledTimes(2);
});

it("routes a public home survey link without requiring an administrative session", async () => {
  window.history.replaceState({}, "", "/avaliacao-domiciliar/test-token");
  const { App } = await import("../../app/App");
  const { authService } = await import("../auth/auth.service");
  vi.spyOn(authService, "resume").mockRejectedValue(new Error("anonymous"));
  const form = vi.spyOn(homeSurveysService, "publicForm").mockResolvedValue({ campaignName: "Alta", expiresAt: "2050-01-03T00:00:00Z", questions: [] });
  const view = await render(<App />);
  try {
    expect(form).toHaveBeenCalledWith("test-token");
    expect(view.host.textContent).toContain("Alta");
  } finally { await view.close(); window.history.replaceState({}, "", "/"); }
});
