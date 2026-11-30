import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "../../components/ui/Button";
import { Alert, EmptyState, LoadingState } from "../../components/ui/Feedback";
import { BaseModal } from "../../components/ui/BaseModal";
import { ApiError } from "../../services/http";
import { sectorsService, type Sector } from "../sectors/sectors";
import { formatPhone, MAX_PUBLIC_MESSAGE_LENGTH, ombudsmanService, phonePayload, type Ticket, type TicketPage, type TicketStatus, type TicketType } from "./ombudsman";
import { pagesService, type ContentPage } from "../content/pages";
import { submissionsService } from "../surveys/submissions";

const types: Record<TicketType, string> = { complaint: "Reclamação", compliment: "Elogio", suggestion_other: "Sugestão ou outro" };
const statuses: Record<TicketStatus, string> = { open: "Aberta", read: "Lida", contact_attempt: "Tentativa de contato", contact_failed: "Contato sem sucesso", resolved: "Resolvida" };
const nextStatuses: Record<TicketStatus, TicketStatus[]> = {
  open: ["read", "contact_attempt", "resolved"], read: ["contact_attempt", "resolved"],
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
  const notification = useQuery({ queryKey: ["ombudsman-preferences"], queryFn: ombudsmanService.notifications, retry: false });
  const [savingPreference, setSavingPreference] = useState(false);
  const [page, setPage] = useState<TicketPage | null>(null); const [sectors, setSectors] = useState<Sector[]>([]);
  const [sectorId, setSectorId] = useState(""); const [type, setType] = useState(""); const [status, setStatus] = useState("");
  const [pageNumber, setPageNumber] = useState(1); const [selected, setSelected] = useState<Ticket | null>(null);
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
  const load = async (nextPage = pageNumber) => {
    setBusy(true); setError(undefined);
    try { setPage(await ombudsmanService.list({ page: nextPage, pageSize: 20, sectorId: sectorId ? Number(sectorId) : undefined, ticketType: type ? type as TicketType : undefined, status: status ? status as TicketStatus : undefined })); setPageNumber(nextPage); }
    catch (cause) { handleError(cause); } finally { setBusy(false); }
  };
  useEffect(() => { void load(1); sectorsService.list().then(setSectors).catch(() => undefined); }, []);
  useEffect(() => { const update = () => { void load(); if (selected) void detail(selected.id); }; window.addEventListener("fhdod:ombudsman-updated", update); return () => window.removeEventListener("fhdod:ombudsman-updated", update); });
  const detail = async (id: number) => { try { setSelected(await ombudsmanService.get(id)); } catch (cause) { handleError(cause); } };
  const update = async (next: TicketStatus) => {
    if (!selected || !window.confirm(`Alterar status para ${statuses[next]}?`)) return;
    setBusy(true); setError(undefined);
    try { await ombudsmanService.updateStatus(selected.id, next); await detail(selected.id); await load(); }
    catch (cause) { handleError(cause); } finally { setBusy(false); }
  };
  if (forbidden) return <Alert tone="danger">Acesso à Ouvidoria administrativa negado.</Alert>;
  const detailContent: ReactNode = selected && <>
    <p><strong>{types[selected.ticketType]}</strong> · {statuses[selected.status]}</p><p style={{ whiteSpace: "pre-wrap" }}>{selected.body}</p><p>Telefone: {selected.phone ? formatPhone(selected.phone) : "não informado"}</p><p className="small text-secondary">Registrada em {new Date(selected.occurredAt).toLocaleString("pt-BR")}</p>
    <div className="d-flex flex-wrap gap-2">{nextStatuses[selected.status].filter((next) => next !== "contact_attempt" || Boolean(selected.phone)).map((next) => <Button key={next} type="button" variant="secondary" disabled={busy} onClick={() => { void update(next); }}>{statuses[next]}</Button>)}</div>
  </>;
  return <section><div className="fhdod-page-heading"><div><p className="eyebrow">Administração</p><h1>Ouvidoria</h1><p>Consulte manifestações e acompanhe o atendimento.</p></div></div>
    {notification.data && <label className="fhdod-choice-option mb-3"><input type="checkbox" checked={notification.data.toastsEnabled} disabled={savingPreference} onChange={event => { const enabled = event.target.checked; setSavingPreference(true); void ombudsmanService.setToastsEnabled(enabled).then(value => { queryClient.setQueryData(["ombudsman-preferences"], value); queryClient.setQueriesData({ queryKey: ["ombudsman-notifications"] }, value); }).catch(handleError).finally(() => setSavingPreference(false)); }} /> Ativar notificações na tela</label>}
    {error && <Alert tone="danger">{error}</Alert>}
    <form className="fhdod-profile-card mb-3 d-flex flex-wrap gap-2 align-items-end" onSubmit={(event) => { event.preventDefault(); void load(1); }}>
      <label>Setor<select className="form-select" value={sectorId} onChange={(event) => setSectorId(event.target.value)}><option value="">Todos</option>{sectors.map((sector) => <option value={sector.id} key={sector.id}>{sector.name}</option>)}</select></label>
      <label>Tipo<select className="form-select" value={type} onChange={(event) => setType(event.target.value)}><option value="">Todos</option>{Object.entries(types).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
      <label>Status<select className="form-select" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">Todos</option>{Object.entries(statuses).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
      <Button type="submit" className="fhdod-ombudsman-submit" loading={busy}>Filtrar</Button>
    </form>
    {!page && busy && <LoadingState />}
    {page && (page.items.length === 0 ? <EmptyState title="Sem manifestações">Nenhum registro corresponde aos filtros.</EmptyState> :
      <div className="table-responsive bg-white rounded-3 border"><table className="table mb-0"><thead><tr><th>Protocolo</th><th>Setor</th><th>Tipo</th><th>Status</th><th>Data</th><th>Ação</th></tr></thead><tbody>{page.items.map((ticket) => <tr key={ticket.id}><td>{ticket.id}</td><td>{sectors.find((sector) => sector.id === ticket.sectorId)?.name ?? ticket.sectorId}</td><td>{types[ticket.ticketType]}</td><td>{statuses[ticket.status]}</td><td>{new Date(ticket.occurredAt).toLocaleString("pt-BR")}</td><td><Button type="button" variant="tertiary" onClick={() => { void detail(ticket.id); }}>Detalhes</Button></td></tr>)}</tbody></table></div>)}
    {page && page.total > page.pageSize && <div className="d-flex gap-2 align-items-center mt-3"><Button type="button" variant="secondary" disabled={busy || pageNumber <= 1} onClick={() => { void load(pageNumber - 1); }}>Anterior</Button><span>Página {pageNumber} de {Math.ceil(page.total / page.pageSize)}</span><Button type="button" variant="secondary" disabled={busy || pageNumber * page.pageSize >= page.total} onClick={() => { void load(pageNumber + 1); }}>Próxima</Button></div>}
    <BaseModal open={Boolean(selected)} title="Detalhes da manifestação" onRequestClose={() => setSelected(null)} busy={busy}>{detailContent}</BaseModal>
  </section>;
}
