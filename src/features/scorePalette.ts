import { satisfactionScoreColors } from "./analyticsChartColors";

export const scorePalette: Readonly<Record<number, string>> = satisfactionScoreColors;

export function scoreColor(score: number): string {
  return scorePalette[score] ?? "#64748B";
}
