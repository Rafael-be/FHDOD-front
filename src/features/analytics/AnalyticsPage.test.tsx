import {act} from "react";
import {createRoot} from "react-dom/client";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {afterEach, expect, it, vi} from "vitest";
import {AnalyticsPage, Donut} from "./AnalyticsPage";
import {analyticsService, type AnalyticsDashboard} from "./analytics";
import {sectorsService} from "../sectors/sectors";

Object.assign(globalThis, {IS_REACT_ACT_ENVIRONMENT: true});
afterEach(() => vi.restoreAllMocks());
const report = (started=100, complete=70, shifts: AnalyticsDashboard["shifts"] = [
  {id:10,name:"Madrugada",sector_id:2,completed:20,percentage:0},
  {id:11,name:"Dia",sector_id:2,completed:30,percentage:0},
  {id:12,name:"Noite",sector_id:2,completed:20,percentage:0},
]): AnalyticsDashboard => ({
  sessions:{started,complete,incomplete:started-complete,inProgress:started-complete,endedOrExpired:0,closedIncomplete:0,unknownDeadline:0,completionRate:started ? 100*complete/started : null,nonCompletionRate:started ? 100*(started-complete)/started : null},
  nps:{responses:10,promoters:5,passives:3,detractors:2,value:30},shifts,unclassifiedCompleted:0,
  questions:[],sectors:[{sector_id:2,started,complete}],daily:[{day:"2026-11-01",started,complete}],dailyAnswers:[],distribution:[],ombudsman:[],teamAttributionAvailable:false,responseRate:null,privacyNotice:"",timeZone:"America/Sao_Paulo",
});
async function render(canManage = false) {
  if (!vi.isMockFunction(analyticsService.dropouts)) vi.spyOn(analyticsService,"dropouts").mockResolvedValue([]);
  if (!vi.isMockFunction(analyticsService.questionDistribution)) vi.spyOn(analyticsService,"questionDistribution").mockResolvedValue({sectorId:2,formVersionId:40,questions:[]});
  if (!vi.isMockFunction(analyticsService.criticalQuestions)) vi.spyOn(analyticsService,"criticalQuestions").mockResolvedValue({minimumResponses:5,items:[]});
  const container=document.createElement("div"),root=createRoot(container),client=new QueryClient();
  await act(async()=>root.render(<QueryClientProvider client={client}><AnalyticsPage canManage={canManage} userId={1}/></QueryClientProvider>));
  for (let attempt=0; attempt<30 && !container.textContent?.includes("Taxa de conclusão:"); attempt++) {
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,10));});
  }
  return {container,root,client,cleanup:async()=>{await act(async()=>root.unmount());client.clear();}};
}
const apply=async(container:HTMLElement)=>{await act(async()=>container.querySelector("form")!.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true})));await act(async()=>{await new Promise(resolve=>setTimeout(resolve,10));});};
const change=async(select:HTMLSelectElement,value:string)=>{await act(async()=>{select.value=value;select.dispatchEvent(new Event("change",{bubbles:true}));});};

it("restaura select nativo de setor, gráfico de um dia e séries 100/70", async()=>{
  vi.spyOn(sectorsService,"list").mockResolvedValue([{id:2,name:"Internação",code:"INT",deletedAt:null},{id:4,name:"Pronto Atendimento",code:"PA",deletedAt:null}]);
  const dashboard=vi.spyOn(analyticsService,"overview").mockResolvedValue({consolidated:report(),sectors:[]});
  const {container,cleanup}=await render(true);
  try {
    const sector=container.querySelector("#analytics-sector") as HTMLSelectElement;
    const shift=container.querySelector("#analytics-shift") as HTMLSelectElement;
    expect(sector.multiple).toBe(true);
    expect([...sector.options].map(option=>option.text)).toEqual(["Internação","Pronto Atendimento"]);
    expect([...shift.options].map(option=>option.text)).toEqual(["Todos os turnos","Madrugada","Dia","Noite"]);
    expect(container.textContent).toContain("Taxa de conclusão: 70%");
    expect(container.textContent).toContain("Nota média NPSIndisponível");
    expect(container.textContent).not.toContain("Distribuição por pergunta do formulário vigente");
    expect(container.textContent).not.toContain("Satisfação por pergunta global");
    expect(container.textContent).not.toContain("Ouvidoria por tipo e status");
    const lines=container.querySelectorAll("polyline");
    expect(lines).toHaveLength(2);
    expect(lines[0].getAttribute("points")).not.toBe(lines[1].getAttribute("points"));
    expect(container.querySelector(".fhdod-chart-value-started")?.textContent).toBe("Iniciadas: 100");
    expect(container.querySelector(".fhdod-chart-value-complete")?.textContent).toBe("Concluídas: 70");
    expect(container.querySelector("table tbody")?.textContent).toContain("10070");
    expect(container.textContent).toContain("Madrugada20");
    expect(container.textContent).toContain("Dia30");
    expect(container.textContent).toContain("Noite20");
    await change(sector,"2"); await apply(container);
    expect(dashboard.mock.lastCall?.[0]).toMatchObject({sectorId:2});
    await vi.waitFor(() => expect(container.textContent).toContain("Distribuição por pergunta do formulário vigente"));
    await change(sector,""); await apply(container);
    expect(sector.selectedOptions).toHaveLength(0);
    expect(container.textContent).not.toContain("Distribuição por pergunta do formulário vigente");
    expect(container.textContent).toContain("Pesquisas completas por setor");
  } finally {await cleanup();}
});

it("envia shiftName em uma única consulta e combina filtro de setor", async()=>{
  vi.spyOn(sectorsService,"list").mockResolvedValue([{id:2,name:"Internação",code:"INT",deletedAt:null},{id:4,name:"Pronto Atendimento",code:"PA",deletedAt:null}]);
  const dashboard=vi.spyOn(analyticsService,"overview").mockImplementation(async filter=>{
    if (filter.shiftName==="Madrugada" && filter.sectorId===2) {
      return {consolidated:report(30,20,[{id:10,name:"Madrugada",sector_id:2,completed:20,percentage:100}]),sectors:[]};
    }
    if (filter.shiftName==="Madrugada") {
      return {consolidated:report(50,30,[
        {id:10,name:"Madrugada",sector_id:2,completed:20,percentage:67},
        {id:13,name:"Madrugada",sector_id:4,completed:10,percentage:33},
      ]),sectors:[]};
    }
    return {consolidated:report(),sectors:[]};
  });
  const {container,cleanup}=await render();
  try {
    const shift=container.querySelector("#analytics-shift") as HTMLSelectElement;
    const sector=container.querySelector("#analytics-sector") as HTMLSelectElement;
    await change(shift,"Madrugada"); await apply(container);
    expect(dashboard.mock.lastCall?.[0]).toMatchObject({shiftName:"Madrugada"});
    expect(dashboard.mock.calls.filter(call=>call[0].shiftName==="Madrugada")).toHaveLength(1);
    expect(container.textContent).toContain("Taxa de conclusão: 60%");
    expect(container.textContent).toContain("Madrugada30");
    await change(sector,"2"); await apply(container);
    expect(dashboard.mock.lastCall?.[0]).toMatchObject({sectorId:2,shiftName:"Madrugada"});
    await vi.waitFor(() => expect(container.textContent).toContain("Madrugada20"));
  } finally {await cleanup();}
});

it("mostra falha da API sem indicadores antigos", async()=>{
  vi.spyOn(sectorsService,"list").mockResolvedValue([{id:2,name:"Internação",code:"INT",deletedAt:null}]);
  vi.spyOn(analyticsService,"overview").mockRejectedValue(new Error("Falha da API de indicadores"));
  const {container,cleanup}=await render();
  try {
    expect(container.textContent).toContain("Falha da API de indicadores");
    expect(container.textContent).not.toContain("Visão geral");
  } finally {await cleanup();}
});

it("envia múltiplos setores e exibe o consolidado e a comparação fornecidos pela API", async()=>{
  vi.spyOn(sectorsService,"list").mockResolvedValue([{id:2,name:"Internação",code:"INT",deletedAt:null},{id:4,name:"Emergência",code:"EME",deletedAt:null}]);
  const overview=vi.spyOn(analyticsService,"overview").mockResolvedValue({
    consolidated:{...report(),satisfaction:{responses:20,mean:4.2,positivePercentage:80},nps:{responses:10,promoters:5,passives:3,detractors:2,value:30}},
    sectors:[{sectorId:2,satisfactionMean:4,npsMean:8,npsScore:20,positivePercentage:75,completionRate:70,responses:12,npsResponses:6,started:10,completed:7},{sectorId:4,satisfactionMean:4.5,npsMean:9,npsScore:40,positivePercentage:85,completionRate:90,responses:8,npsResponses:4,started:10,completed:9}],
  });
  const {container,cleanup}=await render(true);
  try {
    const sector=container.querySelector("#analytics-sector") as HTMLSelectElement;
    await act(async()=>{sector.options[0].selected=true;sector.options[1].selected=true;sector.dispatchEvent(new Event("change",{bubbles:true}));});
    await apply(container);
    expect(overview.mock.lastCall?.[0]).toMatchObject({sectorIds:[2,4]});
    expect(container.textContent).toContain("Satisfação média4,2 / 5");
    expect(container.textContent).toContain("NPS consolidado30");
    expect(container.textContent).toContain("Emergência4,5408");
  } finally {await cleanup();}
});

it("associa a cor do donut ao valor real da nota mesmo fora de ordem", async()=>{
  const container=document.createElement("div"),root=createRoot(container);
  await act(async()=>root.render(<Donut rows={[{label:"Nota 5",value:1,score:5},{label:"Nota 1",value:2,score:1},{label:"Nota 3",value:3,score:3}]}/>));
  const labels=[...container.querySelectorAll("li")];
  expect(labels.map(label=>label.style.getPropertyValue("--legend-color"))).toEqual(["#2E7D32","#D32F2F","#FBC02D"]);
  await act(async()=>root.unmount());
});
