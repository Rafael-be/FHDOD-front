import {act} from "react";
import {createRoot} from "react-dom/client";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {afterEach, expect, it, vi} from "vitest";
import {TvWallConfig} from "./TvWall";
import {analyticsService} from "../analytics/analytics";
import {loadPublicDisplay, parsePublicDisplay} from "./tvDisplay";
import {App} from "../../app/App";
import {api} from "../../services/http";
import {sectorsService} from "../sectors/sectors";
import {authService} from "../auth/auth.service";

Object.assign(globalThis, {IS_REACT_ACT_ENVIRONMENT: true});
afterEach(() => {vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); window.history.replaceState({}, "", "/");});
it("consulta apenas a rota pública sem cookies e recupera após falha no intervalo de contingência", async () => {
  vi.useFakeTimers();
  const resume = vi.spyOn(authService, "resume").mockRejectedValue(new Error("anonymous"));
  const response = () => Response.json({data: {periodDays: 7, refreshSeconds: 30, indicators: [{id:"npsMean",value:0,status:"available"}, {id:"npsGroups",value:{promoters:4,passives:3,detractors:3},status:"available"}, {id:"completionRate",value:null,status:"no_data"}], body:"texto privado"}});
  const fetch = vi.fn().mockResolvedValueOnce(response()).mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(response());
  vi.stubGlobal("fetch", fetch);
  window.history.replaceState({}, "", "/tv-wall");
  const host = document.createElement("div"), root = createRoot(host);
  await act(async () => root.render(<App/>));
  await act(async () => vi.advanceTimersByTimeAsync(5));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith("/api/public/tv-wall", expect.objectContaining({credentials:"omit"}));
  expect(resume).not.toHaveBeenCalled();
  expect(host.querySelector(".wall-sector-selector")).toBeNull();
  expect(host.textContent).toContain("0.0");
  expect(host.querySelector(".wall-score-scale")?.textContent).toBe("/10");
  expect(host.querySelector(".wall-live")?.textContent).toBe("Ao vivo");
  expect(host.textContent).toContain("Últimos 7 dias · atualização automática");
  expect(host.textContent).not.toContain("dias completos");
  expect(host.textContent).toContain("Sem dados no período");
  expect(host.querySelector(".tv-wall-charts")).toBeNull();
  expect(host.querySelector(".fhdod-analytics")).toBeNull();
  expect(host.textContent).not.toContain("texto privado");
  await act(async () => vi.advanceTimersByTimeAsync(30005));
  expect(host.textContent).toContain("Não foi possível atualizar os indicadores");
  expect(host.querySelector(".wall-live")?.textContent).toBe("Atualização interrompida");
  await act(async () => vi.advanceTimersByTimeAsync(30005));
  expect(host.textContent).toContain("0.0");
  await act(async () => root.unmount());
  await vi.advanceTimersByTimeAsync(30000);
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
  await act(async()=>listeners.get("indicators")?.({data:JSON.stringify({periodDays:7,refreshSeconds:60,indicators:[{id:"npsMean",value:4.2,status:"available"}]})} as MessageEvent));
  expect(host.textContent).toContain("4.2");
  await act(async()=>listeners.get("indicators")?.({data:JSON.stringify({periodDays:7,refreshSeconds:60,indicators:[{id:"npsMean",value:null,status:"privacy_suppressed"}]})} as MessageEvent));
  expect(host.textContent).toContain("Dados insuficientes para exibição");
  await act(async()=>root.unmount());
  expect(close).toHaveBeenCalled();
});

it("consulta HTTP a cada 30 segundos com SSE ativo, sem duplicar conexão", async () => {
  vi.useFakeTimers();
  const sources: {listeners:Map<string,(event:MessageEvent)=>void>; close:ReturnType<typeof vi.fn>; onerror?:()=>void}[] = [];
  class FakeEventSource {
    listeners=new Map<string,(event:MessageEvent)=>void>();
    close=vi.fn();
    onerror?:()=>void;
    constructor(readonly url:string) { sources.push(this); }
    addEventListener(type:string,listener:EventListener) { this.listeners.set(type,listener as (event:MessageEvent)=>void); }
  }
  vi.stubGlobal("EventSource",FakeEventSource);
  let current=10, refreshSeconds=30;
  const request=vi.spyOn(api,"request").mockImplementation(async()=>({periodDays:7,refreshSeconds,indicators:[{id:"npsMean",value:current,status:"available"}]}));
  window.history.replaceState({},"","/tv-wall");
  const host=document.createElement("div"),root=createRoot(host);
  await act(async()=>root.render(<App/>));
  expect(request).toHaveBeenCalledTimes(1);
  const send=(value:number,refreshSeconds=30)=>sources[0].listeners.get("indicators")?.({data:JSON.stringify({periodDays:7,refreshSeconds,indicators:[{id:"npsMean",value,status:"available"}]})} as MessageEvent);
  await act(async()=>send(10));
  expect(host.querySelector(".wall-tile strong")?.textContent).toBe("10.0/10");
  expect(host.querySelector(".wall-live")?.textContent).toBe("Ao vivo");
  current=2;
  await act(async()=>vi.advanceTimersByTimeAsync(30005));
  expect(request).toHaveBeenCalledTimes(2);
  expect(host.querySelector(".wall-tile strong")?.textContent).toBe("2.0/10");
  await act(async()=>vi.advanceTimersByTimeAsync(30005));
  expect(request).toHaveBeenCalledTimes(3);
  expect(sources).toHaveLength(1);
  refreshSeconds=60;
  await act(async()=>send(25,60));
  await act(async()=>vi.advanceTimersByTimeAsync(30005));
  expect(request).toHaveBeenCalledTimes(4);
  await act(async()=>vi.advanceTimersByTimeAsync(30005));
  expect(request).toHaveBeenCalledTimes(4);
  sources[0].onerror?.();
  expect(host.querySelector(".wall-tile strong")?.textContent).toBe("2.0/10");
  await act(async()=>send(0));
  expect(host.querySelector(".wall-tile strong")?.textContent).toBe("0.0/10");
  await act(async()=>root.unmount());
  expect(sources[0].close).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(60000);
  expect(request).toHaveBeenCalledTimes(4);
});

it("aceita NPS de uma resposta e descarta HTTP anterior a SSE e nova configuração", async () => {
  let resolveOld!: (value: unknown)=>void;
  const oldResponse=new Promise<unknown>(resolve=>{resolveOld=resolve;});
  const request=vi.spyOn(api,"request").mockImplementationOnce(async()=>oldResponse).mockResolvedValue({periodDays:7,refreshSeconds:30,indicators:[]});
  const listeners=new Map<string,(event:MessageEvent)=>void>();
  const close=vi.fn();
  class FakeEventSource { addEventListener(type:string,listener:EventListener){listeners.set(type,listener as (event:MessageEvent)=>void);} close=close; }
  vi.stubGlobal("EventSource",FakeEventSource);
  window.history.replaceState({},"","/tv-wall");
  const host=document.createElement("div"),root=createRoot(host);
  await act(async()=>root.render(<App/>));
  expect(request).toHaveBeenCalledTimes(1);
  await act(async()=>listeners.get("indicators")?.({data:JSON.stringify({periodDays:7,refreshSeconds:30,indicators:[{id:"npsMean",value:10,status:"available"},{id:"npsGroups",value:{promoters:100,passives:0,detractors:0},status:"available"}]})} as MessageEvent));
  expect(host.textContent).toContain("10.0");
  expect(host.textContent).toContain("Neutros0%");
  await act(async()=>listeners.get("indicators")?.({data:JSON.stringify({periodDays:3,refreshSeconds:30,indicators:[]})} as MessageEvent));
  expect(host.textContent).toContain("Nenhum indicador publicado.");
  expect(host.textContent).toContain("Últimos 3 dias");
  await act(async()=>resolveOld({periodDays:7,refreshSeconds:30,indicators:[{id:"npsMean",value:1,status:"available"}]}));
  expect(host.textContent).toContain("Nenhum indicador publicado.");
  expect(host.textContent).not.toContain("1.0");
  await act(async()=>root.unmount());
  expect(close).toHaveBeenCalledTimes(1);
});
it("não consulta configuração administrativa mesmo com sessão disponível", async () => {
  const resume = vi.spyOn(authService,"resume").mockResolvedValue({user:{id:7,name:"Gestor",email:"gestor@test.invalid",role:"superuser",mustChangePassword:false}});
  const overview=vi.spyOn(analyticsService,"overview");
  const request=vi.spyOn(api,"request").mockResolvedValue({periodDays:7,refreshSeconds:60,indicators:[{id:"npsMean",value:4.2,status:"available"}]});
  const listeners = new Map<string,(event: MessageEvent)=>void>();
  class FakeEventSource { constructor(readonly url:string) {} addEventListener(type:string,listener:EventListener){listeners.set(type,listener as (event:MessageEvent)=>void);} close(){} }
  vi.stubGlobal("EventSource",FakeEventSource);
  window.history.replaceState({},"","/tv-wall");
  const host=document.createElement("div"),root=createRoot(host);
  await act(async()=>root.render(<App/>));
  await act(async()=>listeners.get("indicators")?.({data:JSON.stringify({periodDays:7,refreshSeconds:60,indicators:[{id:"npsMean",value:4.2}]})} as MessageEvent));
  expect(host.textContent).toContain("4.2");
  expect(host.querySelector(".fhdod-analytics")).toBeNull();
  expect(host.querySelectorAll(".wall-tile")).toHaveLength(1);
  expect(host.querySelector(".wall-sector-selector")).toBeNull();
  expect(resume).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledWith("/api/public/tv-wall",expect.objectContaining({credentials:"omit"}));
  expect(request.mock.calls.every(([path])=>path==="/api/public/tv-wall")).toBe(true);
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
  await act(async () => (host.querySelector('[aria-label="Adiar Média NPS"]') as HTMLButtonElement).click());
  expect(host.querySelector(".wall-tiles h2")?.textContent).toBe("Taxa de conclusão");
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", {bubbles:true,cancelable:true})));
  expect(request).toHaveBeenCalledWith("/api/tv-wall/config", {method:"PUT",body:{...config, indicators:["completionRate","npsMean"]}});
  await act(async () => root.unmount());
  client.clear();
});

it("configura um, vários e todos os setores e recupera a seleção salva", async () => {
  let saved = {periodDays:7,refreshSeconds:30,indicators:["completionRate","nps","npsGroups"],sectorIds:[] as number[]};
  const request = vi.spyOn(api,"request").mockImplementation(async (path, options) => {
    if (path !== "/api/tv-wall/config") throw new Error("Rota administrativa inesperada");
    if (options?.method === "PUT") saved = options.body as typeof saved;
    return saved;
  });
  vi.spyOn(sectorsService,"list").mockResolvedValue([
    {id:2,name:"Internação",code:"INT",deletedAt:null},
    {id:4,name:"Pronto Atendimento",code:"PA",deletedAt:null},
    {id:6,name:"Emergência",code:"EME",deletedAt:null},
    {id:9,name:"Inativo",code:"INA",deletedAt:"2026-01-01T00:00:00Z"},
  ]);
  const mount = async () => {
    const host=document.createElement("div"),root=createRoot(host),client=new QueryClient();
    await act(async()=>root.render(<QueryClientProvider client={client}><TvWallConfig userId={71}/></QueryClientProvider>));
    await vi.waitFor(()=>expect(host.querySelector(".wall-sector-trigger")).not.toBeNull());
    return {host,root,client};
  };
  const first=await mount();
  const trigger=first.host.querySelector(".wall-sector-trigger") as HTMLButtonElement;
  expect(trigger.className).toContain("fhdod-button--secondary");
  expect((first.host.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
  const open=async()=>act(async()=>trigger.click());
  const choose=async(index:number)=>act(async()=>first.host.querySelectorAll<HTMLInputElement>(".wall-sector-option input")[index].click());
  const save=async()=>act(async()=>first.host.querySelector("form")!.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true})));
  await open();
  expect(first.host.textContent).not.toContain("Inativo");
  await act(async()=>document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})));
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  await open(); await choose(0); await save();
  expect(saved.sectorIds).toEqual([2]);
  await choose(1); await save();
  expect(saved.sectorIds).toEqual([2,4]);
  await act(async()=>first.host.querySelector<HTMLButtonElement>(".wall-sector-general")!.click());
  await save();
  expect(saved.sectorIds).toEqual([2,4,6]);
  expect(trigger.textContent).toContain("Todos os setores");
  expect(request).toHaveBeenCalledWith("/api/tv-wall/config",expect.objectContaining({method:"PUT",body:expect.objectContaining({sectorIds:[2,4,6]})}));
  await act(async()=>first.root.unmount()); first.client.clear();
  const reloaded=await mount();
  expect(reloaded.host.querySelector(".wall-sector-trigger")?.textContent).toContain("Todos os setores");
  await act(async()=>reloaded.root.unmount()); reloaded.client.clear();
});

it.each([{id:"ombudsman",value:"texto privado"}, {id:"nps",value:"texto privado"}, {id:"npsGroups",value:{promoters: "texto privado"}}, {id:"nps",value:null,status:"available"}, {id:"nps",value:0,status:"privacy_suppressed"}, {id:"nps",value:null,status:"broken"}])("rejeita dados fora do contrato público", async (indicator) => {
  vi.spyOn(api,"request").mockResolvedValue({periodDays:7,refreshSeconds:60,indicators:[indicator]});
  await expect(loadPublicDisplay(new AbortController().signal)).rejects.toThrow("painel inválido");
});

it("preserva zero, classificação e estados sem confundir formatos legados", () => {
  const parsed = parsePublicDisplay({periodDays:1,refreshSeconds:30,indicators:[
    {id:"completionRate",value:0,status:"available"},
    {id:"npsMean",value:0,status:"available"},
    {id:"npsGroups",value:{promoters:0,passives:100,detractors:0},status:"available"},
  ]});
  expect(parsed.indicators.map(item => item.status)).toEqual(["available","available","available"]);
  expect(parsed.indicators[0].value).toBe(0);
  expect(parsed.indicators[1].value).toBe(0);
  expect(parsePublicDisplay({periodDays:1,refreshSeconds:30,indicators:[{id:"nps",value:null}]}).indicators[0].status).toBe("legacy_unavailable");
});

it("apresenta métricas de média, volume zero e tendência incluindo dias sem avaliações", () => {
  const parsed = parsePublicDisplay({periodDays:3,refreshSeconds:30,indicators:[
    {id:"npsMean",value:0,status:"available"},
    {id:"totalEvaluations",value:0,status:"available"},
    {id:"evaluationTrend",value:[{date:"2026-12-01",count:1},{date:"2026-12-02",count:0},{date:"2026-12-03",count:2}],status:"available"},
  ]});
  expect(parsed.indicators).toHaveLength(3);
  expect(parsed.indicators[0]).toMatchObject({id:"npsMean",value:0,status:"available"});
  expect(parsed.indicators[1]).toMatchObject({id:"totalEvaluations",value:0,status:"available"});
  expect(parsed.indicators[2]).toMatchObject({id:"evaluationTrend",value:[{date:"2026-12-01",count:1},{date:"2026-12-02",count:0},{date:"2026-12-03",count:2}],status:"available"});
});
