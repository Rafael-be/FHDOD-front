import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { SectorQuestionsPage } from "./SectorQuestionsPage";
import { formDraftService } from "./formDraft";
import { questionsService, type QuestionScope } from "./questions";
import { sectorsService } from "../sectors/sectors";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
afterEach(() => vi.restoreAllMocks());

it.each([
  { scope: "all_sectors" as QuestionScope, isNps: false, title: "Pergunta global" },
  { scope: "selected_sectors" as QuestionScope, isNps: false, title: "Pergunta compartilhada" },
  { scope: "all_sectors" as QuestionScope, isNps: true, title: "NPS global" },
])("confirma publicação de $title e não publica ao cancelar", async ({ scope, isNps, title }) => {
  const item = { questionId: 8, sourceQuestionVersionId: 11, questionKind: "standard" as const, isNps, text: "Texto novo", position: 1, canEditContent: true };
  vi.spyOn(formDraftService, "get").mockResolvedValue({ sectorId: 2, publishedVersionId: 3, operationalStatus: "active", missingRequirements: [], draftStatus: "drafting", revision: 4, items: [item] });
  vi.spyOn(formDraftService, "readiness").mockResolvedValue({ operationalStatus: "active", draftStatus: "drafting", status: "active", missingRequirements: [], publishedVersionId: 3 });
  vi.spyOn(formDraftService, "history").mockResolvedValue([]);
  vi.spyOn(questionsService, "catalog").mockResolvedValue({ items: [{ id: 8, questionKind: "standard", scope, sectorId: null, isNps, displayOrder: 1, deletedAt: null, versionNumber: 1, text: "Texto antigo", scaleMin: 1, scaleMax: 5, lowScoreThreshold: 2, associations: [{ sectorId: 2 }, { sectorId: 4 }] }], page: 1, pageSize: 100, total: 1 });
  vi.spyOn(sectorsService, "list").mockResolvedValue([{ id: 2, name: "Internação", code: "INT", deletedAt: null }, { id: 4, name: "Emergência", code: "EM", deletedAt: null }]);
  const publish = vi.spyOn(formDraftService, "publish").mockResolvedValue({ published: true, formVersionId: 5, versionNumber: 2 });
  const host = document.createElement("div"), root = createRoot(host), client = new QueryClient();
  await act(async () => root.render(<QueryClientProvider client={client}><SectorQuestionsPage sectorId={2} /></QueryClientProvider>));
  const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent === label)!;
  await act(async () => button("Publicar").click());
  expect(host.querySelector("[role=dialog]")?.textContent).toContain(title);
  if (scope === "selected_sectors") expect(host.querySelector("[role=dialog]")?.textContent).toContain("Emergência");
  await act(async () => button("Cancelar").click());
  expect(publish).not.toHaveBeenCalled();
  await act(async () => button("Publicar").click());
  await act(async () => button("Confirmar publicação").click());
  expect(publish).toHaveBeenCalledWith(2, 4);
  await act(async () => root.unmount());
  client.clear();
});
