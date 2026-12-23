import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ReportsPage } from "./ReportsPage";
import { reportsService, type ReportModel } from "./reports";
import { sectorsService } from "../sectors/sectors";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); document.body.innerHTML = ""; });
function mockDownload() {
  const download = vi.spyOn(reportsService, "downloadJob").mockResolvedValue({ blob: new Blob(["pdf"], { type: "application/pdf" }), disposition: 'attachment; filename="report.pdf"' });
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const createObjectURL = vi.fn(() => "blob:report");
  const revokeObjectURL = vi.fn();
  vi.stubGlobal("URL", class extends URL { static createObjectURL = createObjectURL; static revokeObjectURL = revokeObjectURL; });
  return { download, click, createObjectURL };
}
const options = [
  { type: "general" as const, description: "Experiência do paciente", formats: ["pdf" as const, "xlsx" as const], filters: { from: true, to: true, sectorId: "not_applicable" as const } },
  { type: "sector" as const, description: "Experiência por setor", formats: ["pdf" as const, "xlsx" as const], filters: { from: true, to: true, sectorId: "required" as const } },
  { type: "ombudsman" as const, description: "Ouvidoria gerencial", formats: ["pdf" as const, "xlsx" as const], filters: { from: true, to: true, sectorId: "optional" as const } },
];
it("restringe tipos, valida setor e renderiza indicadores recebidos", async () => {
  vi.spyOn(reportsService, "types").mockResolvedValue(options);
  vi.spyOn(sectorsService, "list").mockResolvedValue([{ id: 3, name: "Internação", code: "INT", deletedAt: null }]);
  const previewResult = vi.spyOn(reportsService, "previewResult").mockResolvedValue({ type: "sector", title: "Experiência por setor", filters: { from: "", to: "", sectorId: 3, sectorName: "Internação", timeZone: "America/Sao_Paulo" }, indicators: { started: 100, completed: 80, completionRate: 80 }, tables: { distribution: [{ score: 5, responses: 20 }] }, recordCount: 100, warnings: [], generatedAt: "", minimumResponses: 5 } satisfies ReportModel);
  const preview = vi.spyOn(reportsService, "createPreviewJob").mockResolvedValue({ jobId: "7bd0c64b-30d6-4b80-a518-44968543b294", status: "completed", attempts: 1, expiresAt: "2050-01-01T00:00:00Z" });
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  await act(async () => { root.render(<ReportsPage canManage={false} />); });
  expect(host.textContent).not.toContain("Ouvidoria gerencial");
  await act(async () => { host.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1].click(); });
  expect(host.textContent).toContain("Selecione um setor");
  const select = host.querySelector<HTMLSelectElement>("select")!;
  await act(async () => { select.value = "3"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await act(async () => { [...host.querySelectorAll("button")].find(button => button.textContent === "Gerar prévia")!.click(); });
  expect(preview).toHaveBeenCalledWith(expect.objectContaining({ type: "sector", sectorId: 3 }));
  expect(previewResult).toHaveBeenCalledTimes(1);
  expect(host.textContent).toContain("Pesquisas iniciadas");
  expect(host.textContent).toContain("80%");
  const tableScroll = host.querySelector(".fhdod-report-tables .table-responsive");
  expect(tableScroll?.querySelector("table")).not.toBeNull();
  expect(tableScroll?.closest(".fhdod-profile-card")).not.toBeNull();
  await act(async () => { root.unmount(); });
});

it("descarta o job concluído quando os filtros mudam", async () => {
  const file = mockDownload();
  vi.spyOn(reportsService, "types").mockResolvedValue(options);
  vi.spyOn(sectorsService, "list").mockResolvedValue([]);
  vi.spyOn(reportsService, "createJob").mockResolvedValue({ jobId: "job-1", status: "completed", attempts: 1, expiresAt: "2099-01-01T00:00:00Z" });
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  await act(async () => { root.render(<ReportsPage canManage={false} />); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  await act(async () => { [...host.querySelectorAll("button")].find(button => button.textContent === "Baixar PDF")!.click(); });
  expect(file.download).toHaveBeenCalledWith("job-1");
  expect(file.click).toHaveBeenCalledOnce();
  expect(host.textContent).toContain("Relatório pronto.");
  const dates = host.querySelectorAll<HTMLInputElement>('input[type="date"]');
  await act(async () => { const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!; setValue.call(dates[0], "2026-01-01"); dates[0].dispatchEvent(new Event("change", { bubbles: true })); });
  expect(host.textContent).not.toContain("Relatório pronto.");
  await act(async () => { root.unmount(); });
});

it("acompanha a fila sem repetir solicitações e libera o arquivo quando concluído", async () => {
  const file = mockDownload();
  vi.spyOn(reportsService, "types").mockResolvedValue(options);
  vi.spyOn(sectorsService, "list").mockResolvedValue([{ id: 3, name: "Internação", code: "INT", deletedAt: null }]);
  const created = { jobId: "b678484c-142b-4214-a243-20de647261b4", status: "pending" as const, attempts: 0, expiresAt: "2050-01-01T00:00:00Z" };
  const create = vi.spyOn(reportsService, "createJob").mockResolvedValue(created);
  const status = vi.spyOn(reportsService, "jobStatus").mockResolvedValueOnce({ ...created, status: "processing", attempts: 1 }).mockResolvedValueOnce({ ...created, status: "completed", attempts: 1 });
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  await act(async () => { root.render(<ReportsPage canManage={true} />); });
  vi.useFakeTimers();
  const pdf = [...host.querySelectorAll("button")].find(button => button.textContent === "Baixar PDF")!;
  await act(async () => { pdf.click(); });
  expect(create).toHaveBeenCalledTimes(1);
  expect(host.textContent).toContain("Relatório na fila");
  expect(pdf.hasAttribute("disabled")).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(status).toHaveBeenCalledTimes(1);
  expect(host.textContent).toContain("Relatório em geração");
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(status).toHaveBeenCalledTimes(2);
  expect(file.download).toHaveBeenCalledWith(created.jobId);
  expect(file.click).toHaveBeenCalledOnce();
  expect(host.textContent).toContain("Relatório pronto.");
  expect([...host.querySelectorAll("button")].some(button => button.textContent === "Baixar relatório pronto")).toBe(false);
  await act(async () => { pdf.click(); });
  expect(create).toHaveBeenCalledTimes(1);
  expect(file.download).toHaveBeenCalledTimes(2);
  await act(async () => { root.unmount(); });
});

it("avisa após dois minutos sem marcar o job como falho nem criar outro", async () => {
  vi.spyOn(reportsService, "types").mockResolvedValue(options);
  vi.spyOn(sectorsService, "list").mockResolvedValue([]);
  const created = { jobId: "b678484c-142b-4214-a243-20de647261b4", status: "pending" as const, attempts: 0, expiresAt: "2050-01-01T00:00:00Z" };
  const create = vi.spyOn(reportsService, "createJob").mockResolvedValue(created);
  vi.spyOn(reportsService, "jobStatus").mockResolvedValue(created);
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  await act(async () => { root.render(<ReportsPage canManage={true} />); });
  vi.useFakeTimers();
  await act(async () => { [...host.querySelectorAll("button")].find(button => button.textContent === "Baixar PDF")!.click(); });
  for (let i = 0; i < 24; i++) await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(host.textContent).toContain("demorando mais que o esperado");
  expect(host.textContent).toContain("Relatório na fila");
  expect(create).toHaveBeenCalledTimes(1);
  await act(async () => { root.unmount(); });
});

it("invalida a prévia local ao alterar filtros sem cancelar o job remoto", async () => {
  vi.spyOn(reportsService, "types").mockResolvedValue(options);
  vi.spyOn(sectorsService, "list").mockResolvedValue([]);
  let finish!: (job: { jobId: string; status: "completed"; attempts: number; expiresAt: string }) => void;
  const created = vi.spyOn(reportsService, "createPreviewJob").mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const result = vi.spyOn(reportsService, "previewResult").mockResolvedValue({ type: "general", title: "Prévia antiga", filters: { from: "", to: "", sectorId: null, sectorName: null, timeZone: "America/Sao_Paulo" }, indicators: {}, tables: {}, recordCount: 0, warnings: [], generatedAt: "", minimumResponses: 5 });
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  await act(async () => root.render(<ReportsPage canManage={false} />));
  await act(async () => { [...host.querySelectorAll("button")].find(button => button.textContent === "Gerar prévia")!.click(); });
  const date = host.querySelector<HTMLInputElement>('input[type="date"]')!;
  await act(async () => { const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!; setValue.call(date, "2026-01-01"); date.dispatchEvent(new Event("change", { bubbles: true })); });
  await act(async () => finish({ jobId: "a04b4917-bc23-49f7-b226-f4cc62584af4", status: "completed", attempts: 1, expiresAt: "2050-01-01T00:00:00Z" }));
  expect(created).toHaveBeenCalledOnce();
  expect(result).not.toHaveBeenCalled();
  expect(host.textContent).not.toContain("Prévia antiga");
  await act(async () => root.unmount());
});
