import { useEffect, useState, type FormEvent } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { Alert, LoadingState } from "../../components/ui/Feedback";
import { Button } from "../../components/ui/Button";
import { loadPublicDisplay, parsePublicDisplay, type Display, type Indicator } from "./tvDisplay";
import { ApiError, api } from "../../services/http";
import { sectorsService } from "../sectors/sectors";
import { AnalyticsPage } from "../analytics/AnalyticsPage";
import { useAuth } from "../auth/AuthContext";

const titles = { completionRate: "Taxa de conclusão", nps: "Índice NPS", npsGroups: "Classificação do NPS" };
type Metric = keyof typeof titles;
interface Settings {periodDays: number; refreshSeconds: number; indicators: Metric[]; sectorIds: number[]}
const configPath = "/api/tv-wall/config";

function Tiles({ indicators, preview = false }: {indicators: Indicator[]; preview?: boolean}) {
  return <div className="wall-tiles">{indicators.map(item => <article className="wall-tile" key={item.id}>
    <h2>{titles[item.id]}</h2>
    {item.value === null ? <p>{preview ? "Pré-visualização" : "Indisponível"}</p> : item.id === "npsGroups" ?
      <div className="wall-bars" role="img" aria-label="Distribuição das classificações NPS"><dl>{[["Promotores", item.value.promoters, "promoters"], ["Neutros", item.value.passives, "passives"], ["Detratores", item.value.detractors, "detractors"]].map(([label, value, kind]) =>
        <div className={`wall-bar wall-bar--${kind}`} key={label}><dt>{label}</dt><dd><span style={{width: `${value}%`}} /><strong>{value}%</strong></dd></div>)}</dl></div> :
      <strong>{item.value}{item.id === "completionRate" && "%"}</strong>}
  </article>)}</div>;
}

export function TvWall() {
  const {status, user} = useAuth();
  const queryClient = useQueryClient();
  const [fullscreenError, setFullscreenError] = useState(false);
  const [live, setLive] = useState<Display>();
  const [connectionError, setConnectionError] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const config = useQuery({queryKey: ["tv-wall-public-filter-config", user?.id], queryFn: () => api.request<Settings>(configPath), enabled: status === "authenticated" && user?.role === "superuser", retry: false});
  const allowedIds = config.data?.sectorIds ?? [];
  const validSelection = selectedIds.length === 0 || selectedIds.every(id => allowedIds.includes(id));
  useEffect(() => {
    if (status !== "anonymous" && status !== "unavailable" && status !== "authenticated") return;
    if (typeof EventSource === "undefined") return;
    if (!validSelection) return;
    const base = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");
    const query = selectedIds.length ? `?sectorIds=${selectedIds.join(",")}` : "";
    const source = new EventSource(`${base}/api/public/tv-wall/events${query}`);
    source.addEventListener("indicators", event => {
      try { setLive(parsePublicDisplay(JSON.parse((event as MessageEvent).data))); setConnectionError(false); if (status === "authenticated") void queryClient.invalidateQueries({queryKey:["analytics-overview"]}); }
      catch { setConnectionError(true); }
    });
    source.addEventListener("refresh-error", () => setConnectionError(true));
    source.onerror = () => setConnectionError(true);
    return () => { source.close(); setLive(undefined); };
  }, [status, selectedIds, validSelection, queryClient]);
  const wall = useQuery({
    queryKey: ["public-tv-wall", selectedIds],
    queryFn: ({signal}) => loadPublicDisplay(signal, selectedIds),
    enabled: (status === "anonymous" || status === "unavailable") && !live && (typeof EventSource === "undefined" || connectionError),
    retry: false, staleTime: 60000,
    refetchInterval: typeof EventSource === "undefined" ? 60000 : false,
  });
  const rateLimited = wall.error instanceof ApiError && (wall.error.status === 429 || wall.error.code === "TV_WALL_RATE_LIMITED");
  return <main className="tv-wall">
    <header><div className="wall-brand"><span className="wall-kicker">FHDOD · PAINEL INSTITUCIONAL</span><h1>Experiência do paciente</h1>{(status === "anonymous" || status === "unavailable") && (live ?? wall.data) && <p>Últimos {(live ?? wall.data)!.periodDays} dias completos · atualização automática</p>}</div>
      {document.fullscreenEnabled && <button onClick={async () => {
        try {
          if (document.fullscreenElement) await document.exitFullscreen();
          else await document.documentElement.requestFullscreen();
          setFullscreenError(false);
        } catch {setFullscreenError(true);}
      }}>Alternar tela cheia</button>}</header>
    {fullscreenError && <p role="status">Tela cheia indisponível neste navegador.</p>}
    {connectionError && <p role="status">Conexão ao vivo interrompida. Reconectando…</p>}
    {config.data && <label className="form-label">Setores exibidos<select className="form-select" multiple size={Math.min(4, Math.max(2, allowedIds.length))} value={selectedIds.map(String)} onChange={event => setSelectedIds(Array.from(event.target.selectedOptions, option => Number(option.value)))}>{allowedIds.map(id => <option key={id} value={id}>Setor {id}</option>)}</select><small>Nenhum selecionado: visão geral autorizada.</small></label>}
    {status === "checking" && <LoadingState/>}
    {status === "unavailable" && <p role="alert">Não foi possível verificar a sessão administrativa. Exibindo somente o painel público.</p>}
    {status === "authenticated" && user && (user.mustChangePassword ? <p>Atualize sua senha para consultar os indicadores.</p> : <AnalyticsPage userId={user.id} canManage={user.role === "superuser"} />)}
    {status === "authenticated" && live && <section aria-label="Indicadores públicos ao vivo"><h2>Indicadores públicos ao vivo</h2><Tiles indicators={live.indicators} /></section>}
    {(status === "anonymous" || status === "unavailable") && <>{wall.isPending && !live && <LoadingState/>}{wall.isError && !live && <p role="alert">{rateLimited ? "Atualização temporariamente limitada." : "Falha ao atualizar os indicadores. Aguarde a reconexão."}</p>}{(live ?? wall.data) && ((live ?? wall.data)!.indicators.length ? <Tiles indicators={(live ?? wall.data)!.indicators}/> : <p>Nenhum indicador publicado.</p>)}</>}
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
    {settings.indicators.length ? <Tiles preview indicators={settings.indicators.map(id => ({id,value:null}))}/> : <p>Exibição desativada.</p>}
    <a href="/tv-wall" target="_blank" rel="noreferrer">Abrir TV pública</a>
  </section>;
}
