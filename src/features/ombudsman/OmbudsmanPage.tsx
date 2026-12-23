import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "../../components/ui/Button";
import { Alert, EmptyState, LoadingState } from "../../components/ui/Feedback";
import { BaseModal } from "../../components/ui/BaseModal";
import { ApiError } from "../../services/http";
import { sectorsService, type Sector } from "../sectors/sectors";
import { formatPhone, MAX_PUBLIC_MESSAGE_LENGTH, ombudsmanService, phonePayload, type Ticket, type TicketComment, type TicketPage, type TicketStatus, type TicketType } from "./ombudsman";
import { pagesService, type ContentPage } from "../content/pages";
import { submissionsService } from "../surveys/submissions";

const types: Record<TicketType, string> = { complaint: "Reclamação", compliment: "Elogio", suggestion_other: "Sugestão ou outro" };
const statuses: Record<TicketStatus, string> = { open: "Aberta", read: "Lida", contact_attempt: "Tentativa de contato", contact_failed: "Contato sem sucesso", resolved: "Resolvida" };
const nextStatuses: Record<TicketStatus, TicketStatus[]> = {
  open: ["read", "resolved"], read: ["contact_attempt", "resolved"],
  contact_attempt: ["contact_failed", "resolved"], contact_failed: ["contact_attempt", "resolved"], resolved: [],
};
const messageOf = (cause: unknown) => cause instanceof ApiError ? cause.message : "Não foi possível concluir a solicitação.";

export function PublicOmbudsmanPage({ sectorId: routeSectorId, sectorName: suppliedSectorName, modal = false, initialType = "compliment", onClose }: { sectorId?: number; sectorName?: string; modal?: boolean; initialType?: TicketType; onClose?: () => void }) {
  const [sectorId, setSectorId] = useState(routeSectorId ? String(routeSectorId) : "");
  const [sectorName, setSectorName] = useState(suppliedSectorName?.trim() ?? "");
  const [ticketType, setTicketType] = useState<TicketType>(initialType);
  const [body, setBody] = useState(""); const [phone, setPhone] = useState(""); const [accepted, setAccepted] = useState(false);
  const [policy, setPolicy] = useState<ContentPage | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string>(); const [receipt, setReceipt] = useState(false);
  useEffect(() => { pagesService.get("lgpd").then(setPolicy).catch(() => setError("A política de privacidade não está disponível para leitura.")); }, []);
  useEffect(() => { if (!routeSectorId || suppliedSectorName?.trim()) return; let active = true; submissionsService.currentForm(routeSectorId).then(({form}) => { if (active) setSectorName(form.sectorName?.trim() ?? ""); }).catch(() => undefined); return () => { active = false; }; }, [routeSectorId, suppliedSectorName]);
  const submit = async (event: FormEvent) => {
    event.preventDefault(); if (!accepted) { setError("Leia e aceite a Política de Privacidade."); return; }
    if (!body.trim()) { setError("Escreva uma mensagem antes de enviar."); return; }
    if (body.length > MAX_PUBLIC_MESSAGE_LENGTH) { setError("A mensagem excede o limite permitido."); return; }
    setBusy(true); setError(undefined);
    try {
      await ombudsmanService.create({ sectorId: Number(sectorId), ticketType, body: body.trim(), phone: phonePayload(phone), policyAccepted: true });
      setReceipt(true); setBody(""); setPhone(""); setAccepted(false);
    } catch (cause) { setError(messageOf(cause)); } finally { setBusy(false); }
  };
  const overLimit = body.length > MAX_PUBLIC_MESSAGE_LENGTH;
  const form = <form onSubmit={(event) => { void submit(event); }}>
    {receipt && <Alert tone="success">Manifestação registrada com sucesso.</Alert>}
    {error && <Alert tone="danger">{error}</Alert>}
    {routeSectorId ? <p>{sectorName ? `Esta manifestação será vinculada ao setor ${sectorName}.` : "Esta manifestação será vinculada ao setor da avaliação."}</p> : <> <label className="form-label" htmlFor="ticket-sector">Código do setor</label><input id="ticket-sector" className="form-control mb-3" type="number" min="1" value={sectorId} onChange={(event) => setSectorId(event.target.value)} readOnly={Boolean(routeSectorId)} required /></>}
    <label className="form-label" htmlFor="ticket-type">Tipo</label><select id="ticket-type" className="form-select mb-3" value={ticketType} onChange={(event) => setTicketType(event.target.value as TicketType)}>{Object.entries(types).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
    <div className="d-flex justify-content-between align-items-baseline gap-2"><label className="form-label mb-2" htmlFor="ticket-body">Mensagem</label><span className={overLimit ? "fhdod-character-count fhdod-character-count--limit" : "fhdod-character-count"} aria-live="polite">{body.length}/{MAX_PUBLIC_MESSAGE_LENGTH}</span></div>
    <textarea id="ticket-body" className={`form-control mb-1${overLimit ? " fhdod-message-over-limit" : ""}`} aria-invalid={overLimit} rows={5} value={body} onChange={(event) => setBody(event.target.value)} aria-describedby="ticket-body-limit" required />
    <div id="ticket-body-limit" className={overLimit ? "fhdod-character-warning" : "fhdod-character-hint"} aria-live="polite">{overLimit ? "A mensagem excede o limite permitido." : ""}</div>
    <label className="form-label" htmlFor="ticket-phone">Telefone com DDD (opcional)</label><input id="ticket-phone" className="form-control mb-3" type="tel" inputMode="numeric" value={phone} onChange={(event) => setPhone(formatPhone(event.target.value))} placeholder="(XX) XXXXX-XXXX" />

    <label className="d-block mb-3"><input type="checkbox" checked={accepted} disabled={!policy || busy} onChange={(event) => setAccepted(event.target.checked)} required /> <span>Li e aceito a <a href="/lgpd" target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}>Política de Privacidade</a>.</span></label>
    <Button type="submit" className="fhdod-ombudsman-submit" loading={busy} disabled={!policy || !accepted || !body.trim() || overLimit || !Number.isInteger(Number(sectorId)) || Number(sectorId) <= 0}>Enviar manifestação</Button>
  </form>;
  if (modal) return <BaseModal open title="Ouvidoria" onRequestClose={onClose} busy={busy}>{form}</BaseModal>;
  return <main className="fhdod-auth-page"><section className="fhdod-profile-card mx-auto"><p className="eyebrow">FHDOD</p><h1>Ouvidoria</h1><p>Envie uma manifestação sobre sua experiência. O telefone é opcional e permite contato posterior.</p>{form}</section></main>;
}

export function OmbudsmanPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState<TicketPage | null>(null); const [sectors, setSectors] = useState<Sector[]>([]);
  const [sectorId, setSectorId] = useState(""); const [period,setPeriod]=useState("all"); const [view, setView] = useState<"all"|"open"|"in_progress"|"resolved">("all");
  const [from,setFrom]=useState(""); const [to,setTo]=useState(""); const [feedback,setFeedback]=useState(""); const requestVersion=useRef(0);
  const [pageNumber, setPageNumber] = useState(1); const [selected, setSelected] = useState<Ticket | null>(null);
  const [expandedId,setExpandedId]=useState<number|null>(null);
  const retainedTickets=useRef(new Map<number,{ticket:Ticket;view:string;sectorId:string}>());
  const closeTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const [commentText, setCommentText] = useState(""); const [commentBusy, setCommentBusy] = useState(false);
  const comments = useQuery({queryKey:["ombudsman-comments",selected?.id],queryFn:()=>ombudsmanService.comments(selected!.id),enabled:Boolean(selected),retry:false});
  const [error, setError] = useState<string>(); const [busy, setBusy] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const handleError = (cause: unknown) => {
    if (cause instanceof ApiError && cause.status === 403 && cause.code !== "CSRF_INVALID") {
      setPage(null);
      setSelected(null);
      setForbidden(true);
    }
    setError(messageOf(cause));
  };
  const load = async (nextPage = pageNumber, nextView = view, nextSector = sectorId, nextPeriod = period, nextFrom = from, nextTo = to) => {
    const version=++requestVersion.current; setBusy(true); setError(undefined);
    const now = new Date();
    const start = nextPeriod === "today" ? new Date(now.getFullYear(),now.getMonth(),now.getDate()) : nextPeriod === "7" || nextPeriod === "30" ? new Date(now.getTime() - Number(nextPeriod)*86400000) : nextPeriod === "month" ? new Date(now.getFullYear(),now.getMonth(),1) : undefined;
    try { const result=await ombudsmanService.list({ page: nextPage, pageSize: 20, view: nextView, sectorId: nextSector ? Number(nextSector) : undefined,from:nextPeriod==="custom"&&nextFrom?new Date(`${nextFrom}T00:00:00-03:00`).toISOString():start?.toISOString(),to:nextPeriod==="custom"&&nextTo?new Date(`${nextTo}T23:59:59.999-03:00`).toISOString():undefined }); if(version===requestVersion.current){const retained=[...retainedTickets.current.values()].filter(item=>item.view===nextView&&item.sectorId===nextSector).map(item=>item.ticket);setPage({...result,items:nextPage===1?[...retained,...result.items.filter(item=>!retained.some(saved=>saved.id===item.id))]:result.items});setPageNumber(nextPage);} }
    catch (cause) { if(version===requestVersion.current)handleError(cause); } finally { if(version===requestVersion.current)setBusy(false); }
  };
  useEffect(() => { void load(1); sectorsService.list().then(setSectors).catch(() => undefined); }, []);
  useEffect(() => { const update = () => { void load(); if (selected) void detail(selected.id); }; window.addEventListener("fhdod:ombudsman-updated", update); return () => window.removeEventListener("fhdod:ombudsman-updated", update); });
  useEffect(()=>()=>{if(closeTimer.current)clearTimeout(closeTimer.current);},[]);
  const detail = async (id: number) => { try { const ticket=await ombudsmanService.get(id); if(closeTimer.current)clearTimeout(closeTimer.current);setSelected(ticket);setExpandedId(id); } catch (cause) { handleError(cause); } };
  const toggleDetail=(id:number)=>{
    if(expandedId===id){setExpandedId(null);closeTimer.current=setTimeout(()=>setSelected(current=>current?.id===id?null:current),220);}
    else void detail(id);
  };
  const update = async (next: TicketStatus) => {
    if (!selected) return;
    setBusy(true); setError(undefined);
    try { await ombudsmanService.updateStatus(selected.id, next); const updated={...selected,status:next};retainedTickets.current.set(updated.id,{ticket:updated,view,sectorId});setSelected(updated);setPage(current=>current?{...current,items:current.items.map(item=>item.id===updated.id?updated:item)}:current);setFeedback(`Manifestação atualizada para ${statuses[next]}.`); }
    catch (cause) { handleError(cause); } finally { setBusy(false); }
  };
  const addComment = async (event: FormEvent) => {
    event.preventDefault(); if (!selected || !commentText.trim() || commentBusy) return;
    setCommentBusy(true);
    try {
      const created = await ombudsmanService.addComment(selected.id,commentText.trim());
      queryClient.setQueryData<{items:TicketComment[];page:number;pageSize:number;total:number}>(["ombudsman-comments",selected.id],current => current ? {...current,items:[...current.items,created],total:current.total+1} : current);
      setCommentText("");
    } catch (cause) { handleError(cause); } finally { setCommentBusy(false); }
  };
  if (forbidden) return <Alert tone="danger">Acesso à Ouvidoria administrativa negado.</Alert>;
  const detailContent: ReactNode = selected && <div className="ombudsman-detail-layout">
    <section className="ombudsman-detail-message" aria-label="Manifestação original"><h3>Manifestação original</h3><p className="ombudsman-detail-meta">{types[selected.ticketType]} · {new Date(selected.createdAt).toLocaleString("pt-BR")}</p><p className="ombudsman-detail-body">{selected.body}</p><p className="ombudsman-detail-meta">Telefone: {selected.phone ? formatPhone(selected.phone) : "não informado"}</p>
    <div className="ombudsman-detail-actions">{nextStatuses[selected.status].filter((next) => next !== "contact_attempt" || Boolean(selected.phone)).map((next) => <Button key={next} type="button" variant="secondary" disabled={busy} onClick={() => { void update(next); }}>{next==="read"?"Assumir":statuses[next]}</Button>)}</div></section>
    <section className="ombudsman-detail-history" aria-label="Histórico de atendimento"><h3>Histórico de atendimento</h3><p className="ombudsman-detail-meta">Visível apenas à equipe autorizada.</p>
      {comments.isLoading ? <LoadingState/> : comments.isError ? <Alert tone="danger">Não foi possível carregar o histórico.</Alert> : comments.data?.items.map(comment=><article key={comment.id} className="border-bottom py-2"><strong>{new Date(comment.createdAt).toLocaleString("pt-BR")} · {comment.authorName}</strong><p className="mb-0">{comment.body}</p></article>)}
      <form onSubmit={event=>{void addComment(event);}}><label className="form-label mt-3" htmlFor="internal-comment">Comentário interno</label><textarea id="internal-comment" className="form-control" rows={3} maxLength={2000} value={commentText} onChange={event=>setCommentText(event.target.value)} /><Button className="mt-2" type="submit" loading={commentBusy} disabled={!commentText.trim()}>Postar comentário</Button></form>
    </section>
  </div>;
  return <section><div className="fhdod-page-heading"><div><p className="eyebrow">Administração</p><h1>Ouvidoria</h1><p>Consulte manifestações e acompanhe o atendimento.</p></div></div>
    {error && <Alert tone="danger">{error}</Alert>}
    {feedback && <Alert tone="success">{feedback}</Alert>}
    <div role="tablist" aria-label="Manifestações" className="ombudsman-tabs">{[["all","Todos"],["open","Abertos"],["in_progress","Assumidos"],["resolved","Resolvidos"]].map(([key,label])=><button role="tab" aria-selected={view===key} key={key} type="button" onClick={()=>{setView(key as typeof view); setPageNumber(1); void load(1,key as typeof view);}}>{label}</button>)}</div>
    <form className="ombudsman-toolbar" onSubmit={(event) => { event.preventDefault(); void load(1); }}>
      <label>Setor<select className="form-select" value={sectorId} onChange={(event) => {setSectorId(event.target.value);void load(1,view,event.target.value);}}><option value="">Todos os setores</option>{sectors.map((sector) => <option value={sector.id} key={sector.id}>{sector.name}</option>)}</select></label>
      <label>Período<select className="form-select" value={period} onChange={(event) => {setPeriod(event.target.value);if(event.target.value!=="custom")void load(1,view,sectorId,event.target.value);}}><option value="all">Todo o período</option><option value="today">Hoje</option><option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option><option value="month">Este mês</option><option value="custom">Personalizado</option></select></label>
      {period==="custom"&&<><label>De<input className="form-control" type="date" value={from} max={to||undefined} onChange={event=>setFrom(event.target.value)} /></label><label>Até<input className="form-control" type="date" value={to} min={from||undefined} onChange={event=>setTo(event.target.value)} /></label><Button type="submit" loading={busy}>Aplicar</Button></>}
      {(sectorId||period!=="all")&&<Button type="button" variant="tertiary" onClick={()=>{setSectorId("");setPeriod("all");setFrom("");setTo("");void load(1,view,"","all","","");}}>Limpar</Button>}
    </form>
    {!page && busy && <LoadingState />}
    {page && (page.items.length === 0 ? <EmptyState title="Sem manifestações">Nenhum registro corresponde aos filtros.</EmptyState> :
      <div className="table-responsive ombudsman-list"><table className="table mb-0"><thead><tr><th>Setor</th><th>Tipo</th><th>Status</th><th>Data</th><th aria-label="Expandir"></th></tr></thead><tbody>{page.items.map((ticket) => <Fragment key={ticket.id}><tr className={`ombudsman-ticket-row${expandedId===ticket.id?" is-expanded":""}`} onClick={()=>toggleDetail(ticket.id)}><td>{ticket.sectorName ?? sectors.find((sector) => sector.id === ticket.sectorId)?.name ?? ticket.sectorId}</td><td>{types[ticket.ticketType]}</td><td>{statuses[ticket.status]}</td><td>{new Date(ticket.occurredAt).toLocaleString("pt-BR")}</td><td><Button type="button" variant="tertiary" aria-expanded={expandedId===ticket.id} aria-controls={`ticket-detail-${ticket.id}`} onClick={(event) => {event.stopPropagation();toggleDetail(ticket.id);}}><span className="ombudsman-chevron" aria-hidden="true">›</span><span className="visually-hidden">{expandedId===ticket.id?"Fechar":"Abrir"} manifestação</span></Button></td></tr>{selected?.id===ticket.id&&<tr className="ombudsman-detail-row"><td colSpan={5}><div className={`ombudsman-expand${expandedId===ticket.id?" is-open":""}`}><section id={`ticket-detail-${ticket.id}`} className="ombudsman-detail" aria-label={`Detalhes da manifestação`}>{detailContent}</section></div></td></tr>}</Fragment>)}</tbody></table></div>)}
    {page && page.total > page.pageSize && <div className="d-flex gap-2 align-items-center mt-3"><Button type="button" variant="secondary" disabled={busy || pageNumber <= 1} onClick={() => { void load(pageNumber - 1); }}>Anterior</Button><span>Página {pageNumber} de {Math.ceil(page.total / page.pageSize)}</span><Button type="button" variant="secondary" disabled={busy || pageNumber * page.pageSize >= page.total} onClick={() => { void load(pageNumber + 1); }}>Próxima</Button></div>}
  </section>;
}
