import { useEffect, useState } from "react";
import { Button } from "../../components/ui/Button";
import { Alert, EmptyState, LoadingState } from "../../components/ui/Feedback";
import { sectorsService, type Sector } from "../sectors/sectors";
import { homeInviteLink, homeSurveysService, type HomeCampaign, type HomeCampaignDetail, type HomeInvite, type HomeStats } from "./homeSurveys";

type Form = Awaited<ReturnType<typeof homeSurveysService.currentForm>>;
const key = (sectorId: number, questionId: number, versionId: number) => `${sectorId}:${questionId}:${versionId}`;
const number = (value: number | null, suffix = "") => value === null ? "Indisponível" : `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(value)}${suffix}`;
const statusName: Record<HomeInvite["status"], string> = { generated: "Gerado, não enviado", sent: "Enviado, aguardando resposta", responded: "Respondido", expired: "Expirado", revoked: "Revogado" };
const date = (value: string | null) => value ? new Date(value).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—";

export function HomeSurveysPage() {
  const [sectors, setSectors] = useState<Sector[] | null>(null);
  const [campaigns, setCampaigns] = useState<HomeCampaign[] | null>(null);
  const [name, setName] = useState("");
  const [sectorIds, setSectorIds] = useState<number[]>([]);
  const [forms, setForms] = useState<Form[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [campaignId, setCampaignId] = useState("");
  const [detail, setDetail] = useState<HomeCampaignDetail | null>(null);
  const [invites, setInvites] = useState<HomeInvite[]>([]);
  const [stats, setStats] = useState<HomeStats | null>(null);
  const [sectorFilter, setSectorFilter] = useState<number | undefined>();
  const [count, setCount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => { let active = true; Promise.all([sectorsService.list(), homeSurveysService.campaigns()])
    .then(([available, existing]) => { if (active) { setSectors(available.filter(item => !item.deletedAt)); setCampaigns(existing); } })
    .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : "Não foi possível carregar campanhas."); });
    return () => { active = false; }; }, []);
  useEffect(() => { if (!campaignId) { setDetail(null); setInvites([]); setStats(null); return; }
    let active = true;
    Promise.all([homeSurveysService.campaign(campaignId), homeSurveysService.invites(campaignId), homeSurveysService.statistics(campaignId, sectorFilter)])
      .then(([campaign, links, statistics]) => { if (active) { setDetail(campaign); setInvites(links); setStats(statistics); } })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : "Não foi possível carregar a campanha."); });
    return () => { active = false; }; }, [campaignId, sectorFilter]);
  const loadForms = async () => {
    if (!sectorIds.length || busy) return;
    setBusy(true); setError("");
    try {
      const available = await Promise.all(sectorIds.map(id => homeSurveysService.currentForm(id)));
      setForms(available);
      setSelected(new Set(available.flatMap(form => form.questions.map(q => key(form.sectorId, q.questionId, q.questionVersionId)))));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível carregar os formulários."); }
    finally { setBusy(false); }
  };
  const create = async () => {
    if (!forms || !name.trim() || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const questions = forms.flatMap(form => form.questions.filter(q => selected.has(key(form.sectorId, q.questionId, q.questionVersionId)))
        .map(q => ({ sectorId: form.sectorId, questionId: q.questionId, questionVersionId: q.questionVersionId })));
      const created = await homeSurveysService.createCampaign({ name: name.trim(), sectorIds, questions });
      setCampaigns(current => [created, ...(current ?? [])]); setCampaignId(created.id); setName(""); setSectorIds([]); setForms(null);
      setNotice("Campanha criada com as perguntas e versões publicadas neste momento.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível criar a campanha."); }
    finally { setBusy(false); }
  };
  const refreshInvites = async () => { if (campaignId) setInvites(await homeSurveysService.invites(campaignId)); };
  const refreshStats = async () => { if (campaignId) setStats(await homeSurveysService.statistics(campaignId, sectorFilter)); };
  const generate = async () => {
    if (!campaignId || busy) return;
    setBusy(true); setError(""); setNotice("");
    try { await homeSurveysService.createInvites(campaignId, count); await refreshInvites(); await refreshStats(); setNotice("Links gerados. O prazo de 48 horas começará apenas quando você registrar o envio."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível gerar os links."); }
    finally { setBusy(false); }
  };
  const updateInvite = async (id: string, action: "send" | "revoke") => {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (action === "send") { await homeSurveysService.markSent(id); setNotice("Envio registrado. O prazo de 48 horas começou agora."); }
      else { await homeSurveysService.revoke(id); setNotice("Convite revogado."); }
      await refreshInvites(); await refreshStats();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível atualizar o convite."); }
    finally { setBusy(false); }
  };
  const copy = async (token: string) => {
    try { await navigator.clipboard.writeText(homeInviteLink(token)); setNotice("Link copiado. Copiar não registra o envio."); }
    catch { setError("Não foi possível copiar. Verifique a permissão da área de transferência."); }
  };
  return <section><div className="fhdod-page-heading"><div><p className="eyebrow">Avaliações domiciliares</p><h1>Campanhas de 48 horas</h1><p>Configure perguntas por setor, gere convites individuais e acompanhe resultados separados das avaliações presenciais.</p></div></div>
    {error && <Alert tone="danger">{error}</Alert>}{notice && <Alert tone="success">{notice}</Alert>}
    {!sectors || !campaigns ? <LoadingState /> : <>
      <section className="fhdod-profile-card mb-4"><h2>Nova campanha</h2>
        <label className="d-block mb-3">Nome<input className="form-control" maxLength={160} value={name} onChange={event => setName(event.target.value)} /></label>
        <fieldset className="mb-3"><legend className="fs-6">Setores</legend><div className="d-flex flex-wrap gap-3">{sectors.map(sector => <label key={sector.id}><input type="checkbox" className="me-2" checked={sectorIds.includes(sector.id)} onChange={() => { setSectorIds(current => current.includes(sector.id) ? current.filter(id => id !== sector.id) : [...current, sector.id]); setForms(null); }} />{sector.name}</label>)}</div></fieldset>
        <Button type="button" variant="secondary" disabled={!sectorIds.length || busy} onClick={() => void loadForms()}>Carregar perguntas publicadas</Button>
        {forms && <div className="mt-3">{forms.map(form => <fieldset className="mb-3" key={form.sectorId}><legend className="fs-6">{form.sectorName} · versão {form.formVersionId}</legend>
          {form.questions.map(q => <label className="d-block" key={key(form.sectorId,q.questionId,q.questionVersionId)}><input type="checkbox" className="me-2" disabled={q.isNps}
            checked={selected.has(key(form.sectorId,q.questionId,q.questionVersionId))} onChange={() => setSelected(current => { const next = new Set(current); const id = key(form.sectorId,q.questionId,q.questionVersionId); if (next.has(id)) next.delete(id); else next.add(id); return next; })} />{q.text}{q.isNps ? " (NPS obrigatório)" : ""}</label>)}
        </fieldset>)}<Button type="button" disabled={!name.trim() || busy} loading={busy} onClick={() => void create()}>Criar campanha</Button></div>}
      </section>
      <section className="fhdod-profile-card mb-4"><h2>Campanhas</h2>{campaigns.length ? <label>Selecionar campanha<select className="form-select" value={campaignId} onChange={event => { setCampaignId(event.target.value); setSectorFilter(undefined); }}><option value="">Selecione</option>{campaigns.map(item => <option key={item.id} value={item.id}>{item.name} · {item.sectorIds.map(id => sectors.find(s => s.id===id)?.name ?? id).join(", ")}</option>)}</select></label> : <EmptyState title="Nenhuma campanha">Crie uma campanha para começar.</EmptyState>}</section>
      {detail && <><section className="fhdod-profile-card mb-4"><h2>{detail.name}</h2><p>Setores: {detail.sectorIds.map(id => sectors.find(s => s.id===id)?.name ?? id).join(", ")}</p><p className="small text-secondary">Perguntas preservadas com a versão publicada no momento da criação.</p>
        <label>Quantidade de convites<input className="form-control" type="number" min="1" max="100" value={count} onChange={event => setCount(Number(event.target.value))} /></label>
        <Button type="button" className="mt-2" disabled={busy || count < 1 || count > 100} loading={busy} onClick={() => void generate()}>Gerar links</Button>
      </section>
      <section className="fhdod-profile-card mb-4"><h2>Convites individuais</h2><p className="small text-secondary">Copie o link para enviá-lo fora do sistema. Depois do envio efetivo, clique em “Registrar envio manual”. Gerar ou copiar um link não inicia a validade.</p>
        {invites.length ? <div className="table-responsive"><table className="table table-sm"><thead><tr><th>Estado</th><th>Criado</th><th>Enviado</th><th>Expira</th><th>Ações</th></tr></thead><tbody>{invites.map(invite => <tr key={invite.id}><td>{statusName[invite.status]}</td><td>{date(invite.createdAt)}</td><td>{date(invite.sentAt)}</td><td>{date(invite.expiresAt)}</td><td className="d-flex flex-wrap gap-2"><Button type="button" variant="secondary" onClick={() => void copy(invite.token)}>Copiar link</Button>{invite.status === "generated" && <Button type="button" disabled={busy} onClick={() => void updateInvite(invite.id,"send")}>Registrar envio manual</Button>}{["generated","sent","expired"].includes(invite.status) && <Button type="button" variant="tertiary" disabled={busy} onClick={() => void updateInvite(invite.id,"revoke")}>Revogar</Button>}</td></tr>)}</tbody></table></div> : <p>Nenhum link gerado.</p>}
      </section>
      <section className="fhdod-profile-card"><h2>Estatísticas domiciliares</h2><label>Filtrar resultados por setor<select className="form-select" value={sectorFilter ?? ""} onChange={event => setSectorFilter(event.target.value ? Number(event.target.value) : undefined)}><option value="">Todos os setores da campanha</option>{detail.sectorIds.map(id => <option key={id} value={id}>{sectors.find(s => s.id===id)?.name ?? id}</option>)}</select></label>
        {stats && <><div className="d-flex flex-wrap gap-3 my-3">{[["Links gerados",stats.counts.generated],["Enviados",stats.counts.sent],["Aguardando",stats.counts.awaiting],["Respondidos",stats.counts.responded],["Expirados",stats.counts.expired],["Revogados",stats.counts.revoked]] .map(([label,value]) => <div className="fhdod-profile-card" key={label}><small>{label}</small><strong className="d-block">{value}</strong></div>)}</div>
          <p>Taxa de resposta: <strong>{number(stats.counts.responseRate,"%")}</strong></p>
          <h3 className="fs-5">Resultados por setor</h3><div className="table-responsive"><table className="table table-sm"><thead><tr><th>Setor</th><th>Respostas</th><th>Satisfação média (1–5)</th><th>Nota média NPS (0–10)</th><th>Índice NPS (−100 a +100)</th></tr></thead><tbody>{stats.bySector.map(row => <tr key={row.sectorId}><td>{row.sectorName}</td><td>{row.responses}</td><td>{number(row.satisfactionMean)}</td><td>{number(row.npsMean)}</td><td>{number(row.npsIndex)}</td></tr>)}</tbody></table></div>
          <h3 className="fs-5 mt-3">Distribuição por pergunta</h3><div className="table-responsive"><table className="table table-sm"><thead><tr><th>Setor</th><th>Pergunta</th><th>Nota</th><th>Respostas</th></tr></thead><tbody>{stats.distribution.map(row => <tr key={`${row.questionId}:${row.score}`}><td>{sectors.find(s => s.id===row.sectorId)?.name ?? row.sectorId}</td><td>{row.text}</td><td>{row.score}</td><td>{row.responses}</td></tr>)}</tbody></table></div>
          <h3 className="fs-5 mt-3">Evolução diária</h3><div className="table-responsive"><table className="table table-sm"><thead><tr><th>Dia</th><th>Respostas</th></tr></thead><tbody>{stats.evolution.map(row => <tr key={row.day}><td>{row.day}</td><td>{row.responses}</td></tr>)}</tbody></table></div>
        </>}
      </section></>}
    </>}
  </section>;
}
