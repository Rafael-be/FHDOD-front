import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { Donut } from "./AnalyticsPage";
import { scoreColor } from "./scorePalette";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("mantém a paleta semântica independente da ordem e de notas ausentes", async () => {
  expect(scoreColor(1)).toBe("#D32F2F");
  expect(scoreColor(5)).toBe("#2E7D32");
  const node = document.createElement("div");
  const root = createRoot(node);
  await act(async () => root.render(<Donut rows={[{score:5,label:"Nota 5",value:3},{score:1,label:"Nota 1",value:1},{score:3,label:"Nota 3",value:0}]} />));
  const donut = node.querySelector<HTMLElement>(".fhdod-donut");
  expect(donut?.style.background).toContain("rgb(46, 125, 50)");
  expect(donut?.style.background).toContain("rgb(211, 47, 47)");
  expect(donut?.style.background).not.toContain("rgb(251, 192, 45)");
  const legend = [...node.querySelectorAll<HTMLElement>(".fhdod-donut-legend li")];
  expect(legend.map(item => [item.getAttribute("aria-label"), item.style.getPropertyValue("--legend-color")])).toEqual([
    ["Nota 5: 3 respostas, 75%", "#2E7D32"],
    ["Nota 1: 1 respostas, 25%", "#D32F2F"],
    ["Nota 3: 0 respostas, 0%", "#FBC02D"],
  ]);
  await act(async () => root.unmount());
});
