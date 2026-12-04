import { api } from "../../services/http";

export type IndicatorStatus = "available" | "no_data" | "privacy_suppressed" | "legacy_unavailable";
export type Indicator = { id: "completionRate" | "npsMean" | "totalEvaluations"; value: number | null; status: IndicatorStatus } |
  { id: "npsGroups"; value: { promoters: number; passives: number; detractors: number } | null; status: IndicatorStatus } |
  { id: "evaluationTrend"; value: { date: string; count: number }[] | null; status: IndicatorStatus };

export interface Display { periodDays: number; refreshSeconds: number; indicators: Indicator[] }

const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object";
const invalid = () => new Error("O servidor retornou um painel inválido.");

function publicIndicator(input: unknown): Indicator {
  if (!object(input)) throw invalid();
  const {id, value, status} = input;
  if (status !== undefined && status !== "available" && status !== "no_data" && status !== "privacy_suppressed") throw invalid();
  const resolvedStatus: IndicatorStatus = status ?? (value === null ? "legacy_unavailable" : "available");
  if ((resolvedStatus === "available") !== (value !== null)) throw invalid();
  const resolvedId = id === "nps" ? "npsMean" : id;
  if (resolvedId === "npsMean" || resolvedId === "completionRate" || resolvedId === "totalEvaluations") {
    if (value === null) return {id: resolvedId, value, status: resolvedStatus};
    if (resolvedId === "npsMean" && typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 10) return {id: resolvedId, value, status: resolvedStatus};
    if (resolvedId !== "npsMean" && integer(value, 0, resolvedId === "completionRate" ? 100 : Number.MAX_SAFE_INTEGER)) return {id: resolvedId, value, status: resolvedStatus};
  }
  if (id === "npsGroups") {
    if (value === null) return {id, value, status: resolvedStatus};
    if (object(value)) {
      const {promoters, passives, detractors} = value;
      if (integer(promoters, 0, 100) && integer(passives, 0, 100) && integer(detractors, 0, 100)) {
        return {id, value: {promoters, passives, detractors}, status: resolvedStatus};
      }
    }
  }
  if (id === "evaluationTrend" && (value === null || Array.isArray(value) && value.every(point => object(point) && typeof point.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(point.date) && integer(point.count, 0, Number.MAX_SAFE_INTEGER)))) {
    return {id, value: value as {date:string;count:number}[] | null, status: resolvedStatus};
  }
  throw invalid();
}

export function parsePublicDisplay(result: unknown): Display {
  if (!object(result) || !integer(result.periodDays, 1, 90) || !integer(result.refreshSeconds, 30, 3600)
    || !Array.isArray(result.indicators) || result.indicators.length > 5) throw invalid();
  const indicators = result.indicators.map(publicIndicator);
  if (new Set(indicators.map(item => item.id)).size !== indicators.length) throw invalid();
  return {periodDays: result.periodDays, refreshSeconds: result.refreshSeconds, indicators};
}
export async function loadPublicDisplay(signal: AbortSignal): Promise<Display> {
  const result = await api.request<unknown>("/api/public/tv-wall", {
    signal, credentials: "omit", refreshOnUnauthorized: false, cache: "no-store",
  });
  return parsePublicDisplay(result);
}
