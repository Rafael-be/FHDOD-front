import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { Alert, LoadingState } from "../../components/ui/Feedback";
import { Button } from "../../components/ui/Button";
import { loadPublicDisplay, parsePublicDisplay, type Display, type Indicator } from "./tvDisplay";
import { ApiError, api } from "../../services/http";
import { sectorsService } from "../sectors/sectors";

const titles = { completionRate: "Taxa de conclusão", npsMean: "Média NPS", npsGroups: "Classificação do NPS", totalEvaluations: "Total de avaliações", evaluationTrend: "Evolução das avaliações" };
const descriptions: Record<Metric, string> = {
  completionRate: "Percentual de respostas concluídas",
  npsMean: "Nota média de 0 a 10",
  npsGroups: "Promotores, neutros e detratores",
  totalEvaluations: "Volume de avaliações recebidas",
  evaluationTrend: "Avaliações ao longo do período",
};
type Metric = keyof typeof titles;
interface Settings {periodDays: number; refreshSeconds: number; indicators: Metric[]; sectorIds: number[]}
const configPath = "/api/tv-wall/config";
let nextWallInstance = 0;

function Tiles({ indicators, preview = false }: {indicators: Indicator[]; preview?: boolean}) {
  return <div className="wall-tiles">{indicators.map(item => <article className={`wall-tile${item.id === "evaluationTrend" ? " wall-tile--trend" : ""}`} key={item.id}>
    <h2>{titles[item.id]}</h2>
    {item.value === null ? <p className="wall-tile-state">{preview ? "Pré-visualização" : item.status === "no_data" ? "Sem dados no período" : item.status === "privacy_suppressed" ? "Dados insuficientes para exibição" : "Indisponível"}</p> : item.id === "npsGroups" ?
      <div className="wall-bars" role="img" aria-label="Distribuição das classificações NPS"><dl>{[["Promotores", item.value!.promoters, "promoters"], ["Neutros", item.value!.passives, "passives"], ["Detratores", item.value!.detractors, "detractors"]].map(([label, value, kind]) =>
        <div className={`wall-bar wall-bar--${kind}`} key={label}><dt>{label}</dt><dd><span style={{width: `${Math.round(Number(value) / Math.max(item.value!.promoters, item.value!.passives, item.value!.detractors, 1) * 100)}%`}} /><strong>{value}%</strong></dd></div>)}</dl></div> : item.id === "evaluationTrend" ?
      <div className="wall-trend" role="img" aria-label={`Avaliações por dia: ${item.value!.map(point => `${point.date}: ${point.count}`).join(", ")}`}><div className="wall-trend-track">{item.value!.map(point => <div className="wall-trend-day" key={point.date} title={`${point.date}: ${point.count} avaliações`}><span className="wall-trend-count">{point.count}</span><span className="wall-trend-bar" style={{height: `${Math.max(2, point.count / Math.max(...item.value!.map(day => day.count), 1) * 100)}%`}} /><span className="wall-trend-date">{point.date.slice(8)}/{point.date.slice(5,7)}</span></div>)}</div></div> :
      <strong>{item.id === "npsMean" ? item.value.toFixed(1) : item.value}{item.id === "completionRate" && "%"}{item.id === "npsMean" && <small className="wall-score-scale">/10</small>}</strong>}
  </article>)}</div>;
}

function ConfigSectorSelector({ ids, names, selected, onChange }: { ids: number[]; names: Map<number, string>; selected: number[]; onChange: (ids: number[]) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); root.current?.querySelector("button")?.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  const allSelected = ids.length > 0 && ids.every(id => selected.includes(id));
  const label = allSelected ? "Todos os setores" : selected.length === 0 ? "Selecionar setores" : selected.length === 1 ? names.get(selected[0]) ?? `Setor ${selected[0]}` : `${selected.length} setores`;
  return <div className="wall-sector-selector" ref={root}>
    <span id="wall-sector-label">Setores exibidos</span>
    <Button type="button" variant="secondary" className="wall-sector-trigger" aria-labelledby="wall-sector-label wall-sector-value" aria-expanded={open} aria-controls="wall-sector-options" disabled={!ids.length} onClick={() => setOpen(value => !value)}><span id="wall-sector-value">{label}</span><span className="wall-sector-chevron" aria-hidden="true" /></Button>
    {open && <div id="wall-sector-options" className="wall-sector-options" role="group" aria-label="Setores incluídos na TV Wall">
      <button type="button" className="wall-sector-general" aria-pressed={allSelected} disabled={ids.length > 200} onClick={() => { onChange(ids); setOpen(false); }}>Selecionar todos os setores</button>
      <div className="wall-sector-list">{ids.map(id => <label className="wall-sector-option" key={id}><input type="checkbox" checked={selected.includes(id)} onChange={() => onChange(selected.includes(id) ? selected.filter(item => item !== id) : [...selected, id])} /><span>{names.get(id) ?? `Setor ${id}`}</span></label>)}</div>
    </div>}
  </div>;
}

export function TvWall() {
  const [instance] = useState(() => ++nextWallInstance);
  const [fullscreenError, setFullscreenError] = useState(false);
  const [display, setDisplay] = useState<Display>();
  const [sseHealthy, setSseHealthy] = useState(false);
  const sseRevision = useRef(0);
  const nextRequest = useRef(0);
  const appliedRequest = useRef(0);
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const base = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");
    const source = new EventSource(`${base}/api/public/tv-wall/events`);
    const fail = () => setSseHealthy(false);
    source.addEventListener("indicators", event => {
      try {
        const next = parsePublicDisplay(JSON.parse((event as MessageEvent).data));
        sseRevision.current++;
        setDisplay(next);
        setSseHealthy(true);
      }
      catch { fail(); }
    });
    source.addEventListener("refresh-error", fail);
    source.onerror = fail;
    return () => { source.close(); };
  }, []);
  const wall = useQuery({
    queryKey: ["public-tv-wall", instance],
    queryFn: async ({signal}) => {
      const startedRevision = sseRevision.current;
      const requestId = ++nextRequest.current;
      return {display: await loadPublicDisplay(signal), startedRevision, requestId};
    },
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });
  const refetchWall = useRef(wall.refetch);
  refetchWall.current = wall.refetch;
  useEffect(() => {
    const timer = window.setInterval(() => { void refetchWall.current(); }, (display?.refreshSeconds ?? 30) * 1000);
    return () => window.clearInterval(timer);
  }, [display?.refreshSeconds]);
  useEffect(() => {
    const result = wall.data;
    if (!result || result.startedRevision !== sseRevision.current || result.requestId <= appliedRequest.current) return;
    appliedRequest.current = result.requestId;
    setDisplay(result.display);
    setSseHealthy(false);
  }, [wall.data]);
  const rateLimited = wall.error instanceof ApiError && (wall.error.status === 429 || wall.error.code === "TV_WALL_RATE_LIMITED");
  const live = Boolean(display && (sseHealthy || !wall.isError));
  return <main className="tv-wall">
    <header><div className="wall-brand"><span className="wall-kicker">FHDOD · PAINEL INSTITUCIONAL</span><h1>Experiência do paciente</h1>{display && <p>Últimos {display.periodDays} dias · atualização automática</p>}</div>
      <div className="wall-header-actions">{display && <span className={`wall-live${live ? "" : " wall-live--paused"}`} role="status"><span className="wall-live-dot" aria-hidden="true" />{live ? "Ao vivo" : "Atualização interrompida"}</span>}{document.fullscreenEnabled && <button onClick={async () => {
        try {
          if (document.fullscreenElement) await document.exitFullscreen();
          else await document.documentElement.requestFullscreen();
          setFullscreenError(false);
        } catch {setFullscreenError(true);}
      }}>Alternar tela cheia</button>}</div></header>
    {fullscreenError && <p role="status">Tela cheia indisponível neste navegador.</p>}
    {wall.isPending && !display && <LoadingState/>}{wall.isError && !sseHealthy && <p role="alert">{rateLimited ? "Atualização temporariamente limitada." : "Não foi possível atualizar os indicadores"}</p>}{display && (display.indicators.length ? <Tiles indicators={display.indicators}/> : <p>Nenhum indicador publicado.</p>)}
  </main>;
}

export function TvWallConfig({userId}: {userId: number}) {
  const client = useQueryClient();
  const key = ["tv-wall-config", userId, "superuser"];
  const config = useQuery({queryKey: key, queryFn: async () => {
    const value = await api.request<Settings>(configPath);
    return {...value, indicators: value.indicators.map(id => (id as string) === "nps" ? "npsMean" : id) as Metric[]};
  }, retry: false});
  const sectors = useQuery({queryKey: ["sectors", userId, true], queryFn: () => sectorsService.list(), retry: false, staleTime: 60000});
  const [draft, setDraft] = useState<Settings>();
  const save = useMutation({
    mutationFn: (settings: Settings) => api.request<Settings>(configPath, {method: "PUT", body: settings}),
    onSuccess: settings => {client.setQueryData(key, settings); setDraft(undefined);},
  });
  if (config.isError || sectors.isError) return <Alert tone="danger">{(config.error ?? sectors.error)?.message}</Alert>;
  if (!config.data || !sectors.data) return <LoadingState/>;
  const settings = draft ?? config.data;
  const activeSectors = sectors.data.filter(item => !item.deletedAt);
  const sectorIds = activeSectors.map(item => item.id);
  const sectorNames = new Map(activeSectors.map(item => [item.id, item.name]));
  const update = (change: Partial<Settings>) => { save.reset(); setDraft({...settings, ...change}); };
  const toggle = (id: Metric) => update({indicators: settings.indicators.includes(id) ? settings.indicators.filter(item => item !== id) : [...settings.indicators, id]});
  const move = (index: number, offset: number) => {
    const order = [...settings.indicators];
    [order[index], order[index + offset]] = [order[index + offset], order[index]];
    update({indicators: order});
  };
  const submit = (event: FormEvent) => {event.preventDefault(); save.mutate(settings);};
  return <section className="tv-wall-config">
    <div className="fhdod-page-heading wall-config-heading"><div><p className="eyebrow">Painel público</p><h1>Configuração da TV Wall</h1><p>Escolha o que aparece na TV e acompanhe a composição antes de salvar.</p></div><a className="wall-config-open" href="/tv-wall" target="_blank" rel="noreferrer">Abrir TV pública <span aria-hidden="true">↗</span></a></div>
    <div className="wall-config-layout"><form className="wall-config-form" onSubmit={submit}><fieldset disabled={save.isPending}>
      <section className="wall-config-card"><div className="wall-config-card-heading"><div><span className="wall-config-step">01</span><h2>Indicadores</h2><p>Selecione os dados que serão exibidos.</p></div><span className="wall-config-count">{settings.indicators.length} de 5</span></div>
        <div className="wall-config-metrics">{(Object.keys(titles) as Metric[]).map(id => <label className="wall-config-metric" key={id}><input type="checkbox" checked={settings.indicators.includes(id)} onChange={() => toggle(id)}/><span><strong>{titles[id]}</strong><small>{descriptions[id]}</small></span></label>)}</div>
      </section>
      <section className="wall-config-card"><div className="wall-config-card-heading"><div><span className="wall-config-step">02</span><h2>Setores e período</h2><p>Defina quais dados entram no painel.</p></div></div>
        <ConfigSectorSelector ids={sectorIds} names={sectorNames} selected={settings.sectorIds} onChange={ids => update({sectorIds: ids})} />
        {settings.indicators.length > 0 && settings.sectorIds.length === 0 && <Alert tone="warning">Selecione ao menos um setor para publicar indicadores.</Alert>}
        <div className="wall-config-fields"><label>Período em dias<input type="number" className="form-control" min="1" max="90" required value={settings.periodDays || ""} onChange={event => update({periodDays: Number(event.target.value)})}/><small>De 1 a 90 dias</small></label>
          <label>Atualização em segundos<input type="number" className="form-control" min="30" max="3600" required value={settings.refreshSeconds || ""} onChange={event => update({refreshSeconds: Number(event.target.value)})}/><small>De 30 a 3600 segundos</small></label></div>
      </section>
      <section className="wall-config-card"><div className="wall-config-card-heading"><div><span className="wall-config-step">03</span><h2>Ordem de exibição</h2><p>Organize a sequência dos indicadores na TV.</p></div></div>
        {settings.indicators.length ? <ol className="wall-config-order">{settings.indicators.map((id,index) => <li key={id}><span className="wall-config-order-number">{String(index + 1).padStart(2,"0")}</span><span>{titles[id]}</span><div><button type="button" disabled={!index} aria-label={`Antecipar ${titles[id]}`} onClick={() => move(index,-1)}>↑</button><button type="button" disabled={index === settings.indicators.length-1} aria-label={`Adiar ${titles[id]}`} onClick={() => move(index,1)}>↓</button></div></li>)}</ol> : <p className="wall-config-empty">Selecione indicadores para definir a ordem.</p>}
      </section>
      {settings.sectorIds.length > 200 && <Alert tone="warning">Selecione até 200 setores.</Alert>}
      {save.isError && <Alert tone="danger">{save.error.message}</Alert>}{save.isSuccess && <Alert tone="success">Configuração salva.</Alert>}
      <div className="wall-config-save"><span>As alterações só aparecem na TV após salvar.</span><Button type="submit" loading={save.isPending} disabled={settings.sectorIds.length > 200 || (settings.indicators.length > 0 && settings.sectorIds.length === 0)}>Salvar configuração</Button></div>
    </fieldset></form>
    <aside className="wall-config-preview"><div className="wall-config-preview-heading"><span className="wall-config-preview-tag">Prévia</span><h2>Composição da TV</h2><p>Ordem e indicadores selecionados. Os números aparecem após salvar.</p></div>{settings.indicators.length ? <Tiles preview indicators={settings.indicators.map(id => ({id,value:null,status:"no_data"}))}/> : <p className="wall-config-preview-empty">Nenhum indicador selecionado.</p>}</aside></div>
  </section>;
}
