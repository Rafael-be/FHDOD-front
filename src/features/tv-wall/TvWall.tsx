import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { Alert, LoadingState } from "../../components/ui/Feedback";
import { Button } from "../../components/ui/Button";
import { loadPublicDisplay, parsePublicDisplay, type Display, type Indicator } from "./tvDisplay";
import { ApiError, api } from "../../services/http";
import { sectorsService } from "../sectors/sectors";
import { useAuth } from "../auth/AuthContext";

const titles = { completionRate: "Taxa de conclusão", nps: "Índice NPS", npsGroups: "Classificação do NPS" };
type Metric = keyof typeof titles;
interface Settings {periodDays: number; refreshSeconds: number; indicators: Metric[]; sectorIds: number[]}
const configPath = "/api/tv-wall/config";

function Tiles({ indicators, preview = false }: {indicators: Indicator[]; preview?: boolean}) {
  return <div className="wall-tiles">{indicators.map(item => <article className="wall-tile" key={item.id}>
    <h2>{titles[item.id]}</h2>
    {item.value === null ? <p className="wall-tile-state">{preview ? "Pré-visualização" : item.status === "no_data" ? "Sem dados no período" : item.status === "privacy_suppressed" ? "Dados insuficientes para exibição" : "Indisponível"}</p> : item.id === "npsGroups" ?
      <div className="wall-bars" role="img" aria-label="Distribuição das classificações NPS"><dl>{[["Promotores", item.value.promoters, "promoters"], ["Neutros", item.value.passives, "passives"], ["Detratores", item.value.detractors, "detractors"]].map(([label, value, kind]) =>
        <div className={`wall-bar wall-bar--${kind}`} key={label}><dt>{label}</dt><dd><span style={{width: `${value}%`}} /><strong>{value}%</strong></dd></div>)}</dl></div> :
      <strong>{item.value}{item.id === "completionRate" && "%"}</strong>}
  </article>)}</div>;
}

function WallSectorSelector({ ids, names, selected, onChange }: { ids: number[]; names: Map<number, string>; selected: number[]; onChange: (ids: number[]) => void }) {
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
  const label = selected.length === 0 ? "Visão geral" : selected.length === 1 ? names.get(selected[0]) ?? `Setor ${selected[0]}` : `${selected.length} setores`;
  return <div className="wall-sector-selector" ref={root}>
    <span id="wall-sector-label">Setores exibidos</span>
    <Button type="button" variant="secondary" className="wall-sector-trigger" aria-labelledby="wall-sector-label wall-sector-value" aria-expanded={open} aria-controls="wall-sector-options" onClick={() => setOpen(value => !value)}><span id="wall-sector-value">{label}</span><span className="wall-sector-chevron" aria-hidden="true" /></Button>
    {open && <div id="wall-sector-options" className="wall-sector-options" role="group" aria-label="Filtrar indicadores por setor">
      <button type="button" className="wall-sector-general" aria-current={selected.length === 0 ? "true" : undefined} onClick={() => { onChange([]); setOpen(false); }}>Visão geral · setores publicados</button>
      <div className="wall-sector-list">{ids.map(id => <label className="wall-sector-option" key={id}><input type="checkbox" checked={selected.includes(id)} onChange={() => onChange(selected.includes(id) ? selected.filter(item => item !== id) : [...selected, id])} /><span>{names.get(id) ?? `Setor ${id}`}</span></label>)}</div>
    </div>}
  </div>;
}

export function TvWall() {
  const {status, user} = useAuth();
  const [fullscreenError, setFullscreenError] = useState(false);
  const [live, setLive] = useState<{ key: string; display: Display }>();
  const [connectionErrorKey, setConnectionErrorKey] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const config = useQuery({queryKey: ["tv-wall-public-filter-config", user?.id], queryFn: () => api.request<Settings>(configPath), enabled: status === "authenticated" && user?.role === "superuser", retry: false});
  const sectors = useQuery({queryKey: ["tv-wall-sector-names", user?.id], queryFn: () => sectorsService.list(), enabled: status === "authenticated" && user?.role === "superuser" && !!config.data, retry: false, staleTime: 60000});
  const allowedIds = config.data?.sectorIds ?? [];
  const validSelection = selectedIds.length === 0 || selectedIds.every(id => allowedIds.includes(id));
  const selectionKey = selectedIds.join(",");
  const currentLive = live?.key === selectionKey ? live.display : undefined;
  const connectionError = connectionErrorKey === selectionKey;
  const sectorNames = new Map((Array.isArray(sectors.data) ? sectors.data : []).map(item => [item.id, item.name]));
  useEffect(() => { if (config.data && !validSelection) setSelectedIds(ids => ids.filter(id => config.data!.sectorIds.includes(id))); }, [config.data, validSelection]);
  useEffect(() => {
    if (status !== "anonymous" && status !== "unavailable" && status !== "authenticated") return;
    if (typeof EventSource === "undefined") return;
    if (!validSelection) return;
    const base = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");
    const query = selectedIds.length ? `?sectorIds=${selectedIds.join(",")}` : "";
    const source = new EventSource(`${base}/api/public/tv-wall/events${query}`);
    const fail = () => {
      setConnectionErrorKey(selectionKey);
      setLive(current => current?.key === selectionKey ? undefined : current);
    };
    source.addEventListener("indicators", event => {
      try { setLive({ key: selectionKey, display: parsePublicDisplay(JSON.parse((event as MessageEvent).data)) }); setConnectionErrorKey(null); }
      catch { fail(); }
    });
    source.addEventListener("refresh-error", fail);
    source.onerror = fail;
    return () => { source.close(); };
  }, [status, selectionKey, validSelection]);
  const wall = useQuery({
    queryKey: ["public-tv-wall", selectionKey],
    queryFn: ({signal}) => loadPublicDisplay(signal, selectedIds),
    enabled: status !== "checking" && validSelection && !currentLive && (typeof EventSource === "undefined" || connectionError),
    retry: false, staleTime: 60000,
    refetchInterval: typeof EventSource === "undefined" || connectionError ? query => ((query.state.data as Display | undefined)?.refreshSeconds ?? 60) * 1000 : false,
  });
  const display = currentLive ?? (validSelection ? wall.data : undefined);
  const rateLimited = wall.error instanceof ApiError && (wall.error.status === 429 || wall.error.code === "TV_WALL_RATE_LIMITED");
  return <main className="tv-wall">
    <header><div className="wall-brand"><span className="wall-kicker">FHDOD · PAINEL INSTITUCIONAL</span><h1>Experiência do paciente</h1>{display && <p>Últimos {display.periodDays} dias completos · atualização automática</p>}</div>
      {document.fullscreenEnabled && <button onClick={async () => {
        try {
          if (document.fullscreenElement) await document.exitFullscreen();
          else await document.documentElement.requestFullscreen();
          setFullscreenError(false);
        } catch {setFullscreenError(true);}
      }}>Alternar tela cheia</button>}</header>
    {fullscreenError && <p role="status">Tela cheia indisponível neste navegador.</p>}
    {config.data && allowedIds.length > 0 && <WallSectorSelector ids={allowedIds} names={sectorNames} selected={selectedIds} onChange={ids => { setConnectionErrorKey(null); setSelectedIds(ids); }} />}
    {status === "checking" && <LoadingState/>}
    {status === "unavailable" && <p role="alert">Não foi possível verificar a sessão administrativa. Exibindo somente o painel público.</p>}
    {status !== "checking" && <>{wall.isPending && !display && <LoadingState/>}{(connectionError || wall.isError) && <p role="alert">{rateLimited ? "Atualização temporariamente limitada." : "Não foi possível atualizar os indicadores"}</p>}{display && (display.indicators.length ? <Tiles indicators={display.indicators}/> : <p>Nenhum indicador publicado.</p>)}</>}
  </main>;
}

export function TvWallConfig({userId}: {userId: number}) {
  const client = useQueryClient();
  const key = ["tv-wall-config", userId, "superuser"];
  const config = useQuery({queryKey: key, queryFn: () => api.request<Settings>(configPath), retry: false});
  const sectors = useQuery({queryKey: ["sectors", userId, true], queryFn: () => sectorsService.list(), retry: false, staleTime: 60000});
  const [draft, setDraft] = useState<Settings>();
  const save = useMutation({
    mutationFn: (settings: Settings) => api.request<Settings>(configPath, {method: "PUT", body: settings}),
    onSuccess: settings => {client.setQueryData(key, settings); setDraft(undefined);},
  });
  if (config.isError || sectors.isError) return <Alert tone="danger">{(config.error ?? sectors.error)?.message}</Alert>;
  if (!config.data || !sectors.data) return <LoadingState/>;
  const settings = draft ?? config.data;
  const update = (change: Partial<Settings>) => { save.reset(); setDraft({...settings, ...change}); };
  const toggle = (id: Metric) => update({indicators: settings.indicators.includes(id) ? settings.indicators.filter(item => item !== id) : [...settings.indicators, id]});
  const move = (index: number, offset: number) => {
    const order = [...settings.indicators];
    [order[index], order[index + offset]] = [order[index + offset], order[index]];
    update({indicators: order});
  };
  const submit = (event: FormEvent) => {event.preventDefault(); save.mutate(settings);};
  return <section><h1>Configuração da TV</h1>
    <form className="fhdod-profile-card" onSubmit={submit}><fieldset disabled={save.isPending}>
      <legend>Indicadores públicos</legend>
      {(Object.keys(titles) as Metric[]).map(id => <label className="d-block" key={id}><input type="checkbox" checked={settings.indicators.includes(id)} onChange={() => toggle(id)}/> {titles[id]}</label>)}
      <label className="d-block my-3">Setores permitidos<select className="form-select" multiple required={!!settings.indicators.length} value={settings.sectorIds.map(String)}
        onChange={event => update({sectorIds: Array.from(event.target.selectedOptions, item => Number(item.value))})}>
        {sectors.data.filter(item => !item.deletedAt).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>Dias completos<input type="number" className="form-control" min="1" max="90" required value={settings.periodDays || ""} onChange={event => update({periodDays: Number(event.target.value)})}/></label>
      <label>Atualização em segundos<input type="number" className="form-control" min="30" max="3600" required value={settings.refreshSeconds || ""} onChange={event => update({refreshSeconds: Number(event.target.value)})}/></label>
      <h2 className="mt-3">Ordem de exibição</h2>
      <ol>{settings.indicators.map((id,index) => <li key={id}>{titles[id]} <button type="button" disabled={!index} aria-label={`Antecipar ${titles[id]}`} onClick={() => move(index,-1)}>↑</button> <button type="button" disabled={index === settings.indicators.length-1} aria-label={`Adiar ${titles[id]}`} onClick={() => move(index,1)}>↓</button></li>)}</ol>
      {settings.sectorIds.length > 200 && <Alert tone="warning">Selecione até 200 setores.</Alert>}
      <Button type="submit" loading={save.isPending} disabled={settings.sectorIds.length > 200}>Salvar configuração</Button>
    </fieldset></form>
    {save.isError && <Alert tone="danger">{save.error.message}</Alert>}
    {save.isSuccess && <Alert tone="success">Configuração salva.</Alert>}
    <h2 className="mt-3">Pré-visualização da composição</h2>
    {settings.indicators.length ? <Tiles preview indicators={settings.indicators.map(id => ({id,value:null,status:"no_data"}))}/> : <p>Exibição desativada.</p>}
    <a href="/tv-wall" target="_blank" rel="noreferrer">Abrir TV pública</a>
  </section>;
}
