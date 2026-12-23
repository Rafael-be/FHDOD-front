import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { FormsPage } from "./FormsPage";
import { formDraftService } from "./formDraft";
import { questionsService } from "./questions";
import { sectorsService } from "../sectors/sectors";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = ""; });

it("confirma antes de trocar de setor quando o formulário tem alterações locais", async () => {
  vi.spyOn(sectorsService, "list").mockResolvedValue([
    { id: 1, name: "Internação", code: "INT", deletedAt: null },
    { id: 2, name: "Emergência", code: "EM", deletedAt: null },
  ]);
  vi.spyOn(formDraftService, "get").mockImplementation(async sectorId => ({ sectorId, publishedVersionId: null, operationalStatus: "preparing", missingRequirements: [], draftStatus: "unpublished", revision: 1, items: [] }));
  vi.spyOn(formDraftService, "readiness").mockResolvedValue({ operationalStatus: "preparing", draftStatus: "unpublished", status: "preparing", missingRequirements: [], publishedVersionId: null });
  vi.spyOn(formDraftService, "history").mockResolvedValue([]);
  vi.spyOn(questionsService, "catalog").mockResolvedValue({ items: [], page: 1, pageSize: 100, total: 0 });
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host);
  const client = new QueryClient();
  await act(async () => root.render(<QueryClientProvider client={client}><FormsPage /></QueryClientProvider>));
  const select = host.querySelector<HTMLSelectElement>(".fhdod-sector-selector select")!;
  expect(host.textContent).not.toContain("Pré-visualização do formulário");
  await act(async () => { [...host.querySelectorAll<HTMLButtonElement>(".fhdod-editor-heading-actions button")].find(button => button.textContent === "Pergunta setorial")!.click(); });
  await act(async () => { const input = host.querySelector<HTMLTextAreaElement>("#new-sector-question")!; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, "Nova pergunta"); input.dispatchEvent(new Event("input", { bubbles: true })); input.dispatchEvent(new Event("change", { bubbles: true })); });
  await act(async () => { [...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Adicionar ao rascunho")!.click(); });
  expect(host.textContent).toContain("Há alterações locais ainda não salvas");
  await act(async () => { select.value = "2"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(select.value).toBe("1");
  expect(host.textContent).toContain("Alterações não salvas");
  await act(async () => { [...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Continuar editando")!.click(); });
  expect(select.value).toBe("1");
  await act(async () => { select.value = "2"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await act(async () => { [...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Sair sem salvar")!.click(); });
  expect(select.value).toBe("2");
  expect(host.textContent).toContain("Setor selecionado: Emergência");
  await act(async () => root.unmount());
  client.clear();
});
