import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../services/http";
import { parseShiftCsv, serializeShiftCsv, shiftScheduleDiff, shiftsService, validateWeeklyRows, type WeeklyShiftRow } from "./shifts";

describe("shiftsService", () => {
  afterEach(() => vi.restoreAllMocks());

  it("consulta modelo e versão vigente", async () => {
    const request = vi.spyOn(api, "request").mockResolvedValue("csv");
    await shiftsService.template();
    await shiftsService.download();
    expect(request).toHaveBeenNthCalledWith(1, "/api/shift-sheets/template");
    expect(request).toHaveBeenNthCalledWith(2, "/api/shift-sheets/current/export");
  });

  it("envia a planilha como corpo binário", async () => {
    const request = vi.spyOn(api, "request").mockResolvedValue({ versionId: 4, warnings: [] });
    await shiftsService.importFile(new Uint8Array([1, 2, 3]));
    expect(request).toHaveBeenCalledWith("/api/shift-sheets", expect.objectContaining({
      method: "POST",
      body: expect.any(Uint8Array),
      headers: { "Content-Type": "application/octet-stream" },
    }));
  });

  it("interpreta uma semana com turno noturno e dia fechado", () => {
    const parsed = parseShiftCsv("\uFEFFcodigo_setor;nome_setor;nome_turno;hora_inicio;hora_fim;dia_semana_iso\nuti;UTI;Noite;22:00;02:00;1\nuti;UTI;FECHADO;00:00;00:00;3\n");
    expect(parsed.issues).toEqual([]);
    expect(parsed.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ dayOfWeek: 1, name: "Noite", closed: false }),
      expect.objectContaining({ dayOfWeek: 3, name: "FECHADO", closed: true }),
    ]));
  });

  it("detecta conflito entre a madrugada do turno anterior e o dia seguinte", () => {
    const rows: WeeklyShiftRow[] = [
      { id: "one", sectorCode: "uti", sectorName: "UTI", name: "Noite", startTime: "22:00", endTime: "06:00", dayOfWeek: 7, closed: false },
      { id: "two", sectorCode: "uti", sectorName: "UTI", name: "Manhã", startTime: "05:00", endTime: "12:00", dayOfWeek: 1, closed: false },
    ];
    expect(validateWeeklyRows(rows).map((issue) => issue.reason)).toContain("sobreposição de faixas");
  });

  it("serializa e calcula alterações sem perder o setor", () => {
    const before: WeeklyShiftRow = { id: "one", sectorCode: "uti", sectorName: "UTI", name: "Dia", startTime: "08:00", endTime: "17:00", dayOfWeek: 1, closed: false };
    const after = { ...before, name: "Atendimento", id: "one" };
    expect(serializeShiftCsv([after])).toContain("uti;UTI;Atendimento;08:00;17:00;1");
    expect(shiftScheduleDiff([before], [after]).changed).toHaveLength(1);
  });
});
