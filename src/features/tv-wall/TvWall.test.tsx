import {act} from "react";
import {createRoot} from "react-dom/client";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {afterEach, expect, it, vi} from "vitest";
import {TvWallConfig} from "./TvWall";
import {analyticsService} from "../analytics/analytics";
import {loadPublicDisplay} from "./tvDisplay";
import {App} from "../../app/App";
import {api} from "../../services/http";
import {sectorsService} from "../sectors/sectors";
import {authService} from "../auth/auth.service";

Object.assign(globalThis, {IS_REACT_ACT_ENVIRONMENT: true});
afterEach(() => {vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); window.history.replaceState({}, "", "/");});
it("consulta apenas a rota pública sem cookies e recupera após falha no intervalo de contingência", async () => {
  vi.useFakeTimers();
  vi.spyOn(authService, "resume").mockRejectedValue(new Error("anonymous"));
  const response = () => Response.json({data: {periodDays: 7, refreshSeconds: 30, indicators: [{id:"nps",value:-12}, {id:"npsGroups",value:{promoters:4,passives:3,detractors:3}}, {id:"completionRate",value:null}], body:"texto privado"}});
  const fetch = vi.fn().mockResolvedValueOnce(response()).mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(response());
  vi.stubGlobal("fetch", fetch);
  window.history.replaceState({}, "", "/tv-wall");
  const host = document.createElement("div"), root = createRoot(host);
  await act(async () => root.render(<App/>));
  await act(async () => vi.advanceTimersByTimeAsync(5));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith("/api/public/tv-wall", expect.objectContaining({credentials:"omit"}));
  expect(host.textContent).toContain("-12");
  expect(host.textContent).toContain("Indisponível");
  expect(host.querySelector(".tv-wall-charts")).toBeNull();
  expect(host.querySelector(".fhdod-analytics")).toBeNull();
  expect(host.textContent).not.toContain("texto privado");
  await act(async () => vi.advanceTimersByTimeAsync(60005));
  expect(host.textContent).toContain("Falha ao atualizar");
  await act(async () => vi.advanceTimersByTimeAsync(60005));
  expect(host.textContent).toContain("-12");
  await act(async () => root.unmount());
  await vi.advanceTimersByTimeAsync(60000);
  expect(fetch).toHaveBeenCalledTimes(3);
});
it("recebe indicadores SSE e fecha a conexão ao desmontar", async () => {
  vi.spyOn(authService,"resume").mockRejectedValue(new Error("anonymous"));
  const listeners = new Map<string,(event: MessageEvent)=>void>();
  const close = vi.fn();
  class FakeEventSource {
    constructor(readonly url: string) {}
    addEventListener(type: string, listener: EventListener) { listeners.set(type,listener as (event: MessageEvent)=>void); }
    close = close;
  }
  vi.stubGlobal("EventSource",FakeEventSource);
  window.history.replaceState({},"","/tv-wall");
  const host=document.createElement("div"),root=createRoot(host);
  await act(async()=>root.render(<App/>));
  await act(async()=>listeners.get("indicators")?.({data:JSON.stringify({periodDays:7,refreshSeconds:60,indicators:[{id:"nps",value:42}]})} as MessageEvent));
  expect(host.textContent).toContain("42");
  await act(async()=>root.unmount());
  expect(close).toHaveBeenCalled();
});
it("mostra apenas indicadores públicos configurados na TV autenticada", async () => {
  vi.spyOn(authService,"resume").mockResolvedValue({user:{id:7,name:"Gestor",email:"gestor@test.invalid",role:"superuser",mustChangePassword:false}});
  const overview=vi.spyOn(analyticsService,"overview");
  const listeners = new Map<string,(event: MessageEvent)=>void>();
  class FakeEventSource { addEventListener(type:string,listener:EventListener){listeners.set(type,listener as (event:MessageEvent)=>void);} close(){} }
  vi.stubGlobal("EventSource",FakeEventSource);
  vi.spyOn(api,"request").mockImplementation(async path => path === "/api/tv-wall/config"
    ? {periodDays:7,refreshSeconds:60,indicators:["nps"],sectorIds:[4]}
    : {periodDays:7,refreshSeconds:60,indicators:[{id:"nps",value:42}]});
  window.history.replaceState({},"","/tv-wall");
  const host=document.createElement("div"),root=createRoot(host);
  await act(async()=>root.render(<App/>));
  await act(async()=>listeners.get("indicators")?.({data:JSON.stringify({periodDays:7,refreshSeconds:60,indicators:[{id:"nps",value:42}]})} as MessageEvent));
  expect(host.textContent).toContain("42");
  expect(host.querySelector(".fhdod-analytics")).toBeNull();
  expect(host.querySelectorAll(".wall-tile")).toHaveLength(1);
  expect(overview).not.toHaveBeenCalled();
  await act(async()=>root.unmount());
});
it("salva a ordem pré-visualizada e os filtros carregados pela API", async () => {
  const config = {periodDays:7, refreshSeconds:60, indicators:["nps","completionRate"],sectorIds:[4]};
  const request = vi.spyOn(api,"request").mockResolvedValue(config);
  vi.spyOn(sectorsService,"list").mockResolvedValue([{id:4, name:"Unidade",code:"U",deletedAt:null}]);
  const host = document.createElement("div"), root = createRoot(host), client = new QueryClient();
  await act(async () => root.render(<QueryClientProvider client={client}><TvWallConfig userId={1}/></QueryClientProvider>));
  await act(async () => {await new Promise(resolve => setTimeout(resolve,10));});
  await act(async () => (host.querySelector('[aria-label="Adiar Índice NPS"]') as HTMLButtonElement).click());
  expect(host.querySelector(".wall-tiles h2")?.textContent).toBe("Taxa de conclusão");
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", {bubbles:true,cancelable:true})));
  expect(request).toHaveBeenCalledWith("/api/tv-wall/config", {method:"PUT",body:{...config, indicators:["completionRate","nps"]}});
  await act(async () => root.unmount());
  client.clear();
});

it.each([{id:"ombudsman",value:"texto privado"}, {id:"nps",value:"texto privado"}, {id:"npsGroups",value:{promoters: "texto privado"}}])("rejeita dados fora do contrato público", async (indicator) => {
  vi.spyOn(api,"request").mockResolvedValue({periodDays:7,refreshSeconds:60,indicators:[indicator]});
  await expect(loadPublicDisplay(new AbortController().signal)).rejects.toThrow("painel inválido");
});
