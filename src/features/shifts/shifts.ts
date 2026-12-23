import { api } from "../../services/http";

export interface ShiftSheetIssue {
  line?: number;
  field?: string;
  sectorCode?: string;
  dayOfWeek?: number;
  rowId?: string;
  reason: string;
  message?: string;
}

export interface ShiftSheetImportResult {
  versionId: number;
  warnings: ShiftSheetIssue[];
}

export interface WeeklyShiftRow {
  id: string;
  sectorCode: string;
  sectorName: string;
  name: string;
  startTime: string;
  endTime: string;
  dayOfWeek: number;
  closed: boolean;
}

export interface ShiftScheduleDiff {
  added: WeeklyShiftRow[];
  removed: WeeklyShiftRow[];
  changed: { before: WeeklyShiftRow; after: WeeklyShiftRow }[];
}

export const WEEK_DAYS = [
  { value: 1, label: "Segunda-feira", shortLabel: "Seg" },
  { value: 2, label: "Terça-feira", shortLabel: "Ter" },
  { value: 3, label: "Quarta-feira", shortLabel: "Qua" },
  { value: 4, label: "Quinta-feira", shortLabel: "Qui" },
  { value: 5, label: "Sexta-feira", shortLabel: "Sex" },
  { value: 6, label: "Sábado", shortLabel: "Sáb" },
  { value: 7, label: "Domingo", shortLabel: "Dom" },
] as const;

const HEADERS = ["codigo_setor", "nome_setor", "nome_turno", "hora_inicio", "hora_fim", "dia_semana_iso"] as const;

function parseLine(line: string): { values: string[]; error?: string } {
  const values: string[] = [];
  let current = "";
  let quoted = false;
  let closed = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (quoted) {
      if (character === '"') {
        if (line[index + 1] === '"') { current += '"'; index += 1; }
        else { quoted = false; closed = true; }
      } else current += character;
    } else if (character === ";") { values.push(current); current = ""; closed = false; }
    else if (character === '"') { if (current || closed) return { values, error: "aspas em posição inválida" }; quoted = true; }
    else { if (closed) return { values, error: "aspas em posição inválida" }; current += character; }
  }
  if (quoted) return { values, error: "aspas não terminadas" };
  values.push(current);
  return { values };
}

function csvEscape(value: string): string {
  return /[;"\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

function rowKey(row: Pick<WeeklyShiftRow, "sectorCode" | "dayOfWeek" | "name" | "startTime" | "endTime">): string {
  return `${row.sectorCode}:${row.dayOfWeek}:${row.name}:${row.startTime}:${row.endTime}`;
}

export function timeToMinutes(value: string): number | undefined {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return undefined;
  const [hour, minute] = value.split(":").map(Number);
  return hour! * 60 + minute!;
}

export function parseShiftCsv(content: string): { rows: WeeklyShiftRow[]; issues: ShiftSheetIssue[] } {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  if (lines.at(-1) === "") lines.pop();
  if (lines.length < 2) return { rows: [], issues: [{ reason: "arquivo sem dados" }] };
  const header = parseLine(lines[0] ?? "");
  if (header.error || header.values.map((value) => value.trim()).join(";") !== HEADERS.join(";")) {
    return { rows: [], issues: [{ line: 1, reason: "estrutura de colunas inválida" }] };
  }
  const rows: WeeklyShiftRow[] = [];
  const issues: ShiftSheetIssue[] = [];
  for (let index = 1; index < lines.length; index += 1) {
    if (!lines[index]?.trim()) continue;
    const line = index + 1;
    const parsed = parseLine(lines[index] ?? "");
    if (parsed.error || parsed.values.length !== HEADERS.length) {
      issues.push({ line, reason: parsed.error ?? "quantidade de colunas inválida" });
      continue;
    }
    const [sectorCode, sectorName, name, startTime, endTime, day] = parsed.values.map((value) => value.trim());
    const dayOfWeek = Number(day);
    if (!sectorCode || !sectorName || !name || !startTime || !endTime) {
      issues.push({ line, sectorCode, reason: "campo obrigatório vazio" });
      continue;
    }
    rows.push({ id: `csv-${line}`, sectorCode, sectorName, name, startTime, endTime, dayOfWeek, closed: name === "FECHADO" });
  }
  return { rows, issues: [...issues, ...validateWeeklyRows(rows)] };
}

export function validateWeeklyRows(rows: readonly WeeklyShiftRow[], expectedSectorCodes: readonly string[] = []): ShiftSheetIssue[] {
  const issues: ShiftSheetIssue[] = [];
  const validRows: WeeklyShiftRow[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const context = { sectorCode: row.sectorCode, dayOfWeek: row.dayOfWeek, rowId: row.id };
    const start = timeToMinutes(row.startTime);
    const end = timeToMinutes(row.endTime);
    if (!Number.isInteger(row.dayOfWeek) || row.dayOfWeek < 1 || row.dayOfWeek > 7) issues.push({ ...context, field: "dia_semana_iso", reason: "dia da semana inválido" });
    if (!row.name.trim()) issues.push({ ...context, field: "nome_turno", reason: "campo obrigatório vazio" });
    if (start === undefined) issues.push({ ...context, field: "hora_inicio", reason: "utilize o formato HH:mm" });
    if (end === undefined) issues.push({ ...context, field: "hora_fim", reason: "utilize o formato HH:mm" });
    if (!row.name.trim() || start === undefined || end === undefined || row.dayOfWeek < 1 || row.dayOfWeek > 7) continue;
    if (row.name === "FECHADO" ? start !== 0 || end !== 0 : start === end) {
      issues.push({ ...context, field: "hora_fim", reason: row.name === "FECHADO" ? "FECHADO exige 00:00;00:00" : "hora inicial e final não podem ser iguais" });
      continue;
    }
    const key = rowKey(row);
    if (seen.has(key)) { issues.push({ ...context, reason: "faixa duplicada" }); continue; }
    seen.add(key);
    validRows.push(row);
  }
  const groups = new Map<string, WeeklyShiftRow[]>();
  for (const row of validRows) {
    const key = `${row.sectorCode}:${row.dayOfWeek}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  for (const group of groups.values()) {
    if (group.some((row) => row.name === "FECHADO") && (group.length !== 1 || group[0]?.name !== "FECHADO")) {
      const row = group[0]!;
      issues.push({ sectorCode: row.sectorCode, dayOfWeek: row.dayOfWeek, rowId: row.id, reason: "FECHADO deve ser a única linha do dia" });
    }
  }
  const segments = new Map<string, { start: number; end: number; row: WeeklyShiftRow; day: number }[]>();
  for (const row of validRows.filter((candidate) => candidate.name !== "FECHADO")) {
    const start = timeToMinutes(row.startTime)!;
    const end = timeToMinutes(row.endTime)!;
    const add = (day: number, segmentStart: number, segmentEnd: number) => {
      if (segmentStart === segmentEnd) return;
      const key = `${row.sectorCode}:${day}`;
      segments.set(key, [...(segments.get(key) ?? []), { start: segmentStart, end: segmentEnd, row, day }]);
    };
    add(row.dayOfWeek, start, end > start ? end : 1440);
    if (end < start) add(row.dayOfWeek === 7 ? 1 : row.dayOfWeek + 1, 0, end);
  }
  for (const [key, entries] of segments) {
    entries.sort((left, right) => left.start - right.start || left.end - right.end);
    let end = 0;
    for (const entry of entries) {
      if (entry.start < end) issues.push({ sectorCode: entry.row.sectorCode, dayOfWeek: entry.day, rowId: entry.row.id, reason: "sobreposição de faixas" });
      end = Math.max(end, entry.end);
    }
    if (groups.get(key)?.some((row) => row.name === "FECHADO")) {
      const entry = entries[0]!;
      issues.push({ sectorCode: entry.row.sectorCode, dayOfWeek: entry.day, rowId: entry.row.id, reason: "faixa invade dia FECHADO" });
    }
  }
  const codes = [...new Set(expectedSectorCodes)];
  for (const code of codes) for (let day = 1; day <= 7; day += 1) {
    if (!rows.some((row) => row.sectorCode === code && row.dayOfWeek === day)) issues.push({ sectorCode: code, dayOfWeek: day, field: "dia_semana_iso", reason: `dia ${day} sem funcionamento ou FECHADO explícito` });
  }
  return issues;
}

export function serializeShiftCsv(rows: readonly WeeklyShiftRow[]): string {
  const sorted = [...rows].sort((left, right) => left.sectorCode.localeCompare(right.sectorCode) || left.dayOfWeek - right.dayOfWeek || timeToMinutes(left.startTime)! - timeToMinutes(right.startTime)! || left.name.localeCompare(right.name));
  const lines = [HEADERS.join(";"), ...sorted.map((row) => [row.sectorCode, row.sectorName, row.name, row.startTime, row.endTime, String(row.dayOfWeek)].map(csvEscape).join(";"))];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function shiftScheduleDiff(before: readonly WeeklyShiftRow[], after: readonly WeeklyShiftRow[]): ShiftScheduleDiff {
  const beforeById = new Map(before.map((row) => [row.id, row]));
  const afterById = new Map(after.map((row) => [row.id, row]));
  const added = after.filter((row) => !beforeById.has(row.id));
  const removed = before.filter((row) => !afterById.has(row.id));
  const changed = before.flatMap((row) => {
    const next = afterById.get(row.id);
    if (!next || rowKey(row) === rowKey(next)) return [];
    return [{ before: row, after: next }];
  });
  return { added, removed, changed };
}

export const shiftsService = {
  template() {
    return api.request<string>("/api/shift-sheets/template");
  },
  download() {
    return api.request<string>("/api/shift-sheets/current/export");
  },
  importFile(file: Uint8Array) {
    return api.request<ShiftSheetImportResult>("/api/shift-sheets", {
      method: "POST",
      body: file,
      headers: { "Content-Type": "application/octet-stream" },
    });
  },
};
