import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { BaseModal } from "../../components/ui/BaseModal";
import { Button } from "../../components/ui/Button";
import { Alert, EmptyState, ErrorState, LoadingState } from "../../components/ui/Feedback";
import { FormField } from "../../components/forms/FormField";
import { ApiError } from "../../services/http";
import { sectorsService, type Sector } from "../sectors/sectors";
import { parseShiftCsv, serializeShiftCsv, shiftScheduleDiff, shiftsService, timeToMinutes, validateWeeklyRows, WEEK_DAYS, type ShiftScheduleDiff, type ShiftSheetIssue, type WeeklyShiftRow } from "./shifts";

const dayLabel = (day: number) => WEEK_DAYS.find((item) => item.value === day)?.label ?? `Dia ${day}`;
const errorMessage = (cause: unknown) => cause instanceof ApiError ? cause.message : "Não foi possível carregar a configuração de turnos.";

function nextRowId(rows: readonly WeeklyShiftRow[], prefix = "local") {
  return `${prefix}-${Date.now()}-${rows.length}-${Math.random().toString(36).slice(2, 7)}`;
}

function replaceSectorRows(allRows: readonly WeeklyShiftRow[], sectorCode: string, sectorRows: readonly WeeklyShiftRow[]) {
  return [...allRows.filter((row) => row.sectorCode !== sectorCode), ...sectorRows];
}

function rowText(row: WeeklyShiftRow) {
  return `${row.name} · ${row.startTime}–${row.endTime}`;
}

interface CalendarSegment {
  row: WeeklyShiftRow;
  day: number;
  start: number;
  end: number;
  continuation: boolean;
}

function segmentsFor(rows: readonly WeeklyShiftRow[]): CalendarSegment[] {
  return rows.flatMap((row) => {
    if (row.closed) return [];
    const start = timeToMinutes(row.startTime);
    const end = timeToMinutes(row.endTime);
    if (start === undefined || end === undefined || start === end) return [];
    if (end > start) return [{ row, day: row.dayOfWeek, start, end, continuation: false }];
    return [
      { row, day: row.dayOfWeek, start, end: 1440, continuation: false },
      { row, day: row.dayOfWeek === 7 ? 1 : row.dayOfWeek + 1, start: 0, end, continuation: true },
    ];
  });
}

function issueLabel(issue: ShiftSheetIssue) {
  const where = issue.dayOfWeek ? `${issue.sectorCode ? `${issue.sectorCode}, ` : ""}${dayLabel(issue.dayOfWeek)}: ` : "";
  return `${where}${issue.message ?? issue.reason}`;
}

function emptyDayRows(rows: readonly WeeklyShiftRow[], day: number) {
  return rows.filter((row) => row.dayOfWeek === day);
}

function CalendarGrid({ rows, issues, onEdit }: { rows: WeeklyShiftRow[]; issues: ShiftSheetIssue[]; onEdit: (row: WeeklyShiftRow) => void }) {
  const segments = segmentsFor(rows);
  const hourLabels = Array.from({ length: 25 }, (_, hour) => `${String(hour).padStart(2, "0")}:00`);
  return <div className="fhdod-calendar-scroll" role="region" aria-label="Calendário semanal de turnos" tabIndex={0}>
    <div className="fhdod-calendar-grid">
      <div className="fhdod-calendar-time-axis" aria-hidden="true">{hourLabels.map((label) => <span key={label} style={{ top: `${Number(label.slice(0, 2)) / 24 * 100}%` }}>{label}</span>)}</div>
      {WEEK_DAYS.map((day) => {
        const dayRows = emptyDayRows(rows, day.value);
        const dayIssues = issues.filter((issue) => issue.dayOfWeek === day.value);
        const closed = dayRows.some((row) => row.closed);
        return <div className={`fhdod-calendar-day ${closed ? "is-closed" : ""}`} key={day.value}>
          <div className="fhdod-calendar-day-heading"><strong>{day.label}</strong><span>{closed ? "Fechado" : dayRows.length ? `${dayRows.length} faixa${dayRows.length === 1 ? "" : "s"}` : "Sem configuração"}</span></div>
          <div className="fhdod-calendar-track">
            {hourLabels.slice(0, -1).map((label, index) => <span className="fhdod-calendar-hour-line" key={label} style={{ top: `${index / 24 * 100}%` }} />)}
            <span className="fhdod-calendar-hour-line" style={{ top: "100%" }} />
            {closed && <div className="fhdod-calendar-closed-label">FECHADO</div>}
            {!closed && dayRows.length === 0 && <div className="fhdod-calendar-empty-label">Sem cobertura declarada</div>}
            {segments.filter((segment) => segment.day === day.value).map((segment) => <button
              className={`fhdod-shift-block ${segment.continuation ? "is-continuation" : ""} ${issues.some((issue) => issue.rowId === segment.row.id) ? "has-error" : ""}`}
              key={`${segment.row.id}-${segment.continuation ? "next" : "start"}`}
              type="button"
              style={{ top: `${segment.start / 1440 * 100}%`, height: `${Math.max(1.8, (segment.end - segment.start) / 1440 * 100)}%` }}
              onClick={() => onEdit(segment.row)}
              title={`${rowText(segment.row)}${segment.continuation ? " · continuação do dia anterior" : ""}`}
            ><strong>{segment.row.name}</strong><span>{segment.continuation ? `continuação · até ${segment.row.endTime}` : `${segment.row.startTime}–${segment.row.endTime}`}</span></button>)}
          </div>
          {dayIssues.length > 0 && <div className="fhdod-calendar-day-issues" role="list" aria-label={`Problemas de ${day.label}`}>{dayIssues.map((issue, index) => <span role="listitem" key={`${issue.reason}-${index}`}>{issue.reason}</span>)}</div>}
        </div>;
      })}
    </div>
  </div>;
}

type EditorState = { row?: WeeklyShiftRow; dayOfWeek: number; name: string; startTime: string; endTime: string };

export function ShiftCalendarPage({ initialSectorId }: { initialSectorId?: number }) {
  const [sectors, setSectors] = useState<Sector[] | null>(null);
  const [allRows, setAllRows] = useState<WeeklyShiftRow[]>([]);
  const [selectedCode, setSelectedCode] = useState("");
  const [originalRows, setOriginalRows] = useState<WeeklyShiftRow[]>([]);
  const [draftRows, setDraftRows] = useState<WeeklyShiftRow[]>([]);
  const [source, setSource] = useState<"current" | "template">("current");
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [editorError, setEditorError] = useState<string>();
  const [copySource, setCopySource] = useState<number | null>(null);
  const [copyTargets, setCopyTargets] = useState<number[]>([]);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [leavePrompt, setLeavePrompt] = useState(false);
  const pendingNavigation = useRef<(() => void) | null>(null);

  const activeSector = useMemo(() => sectors?.find((sector) => sector.code === selectedCode) ?? null, [sectors, selectedCode]);
  const dirty = JSON.stringify(originalRows.map((row) => ({ ...row, id: undefined }))) !== JSON.stringify(draftRows.map((row) => ({ ...row, id: undefined })));
  const localIssues = useMemo(() => validateWeeklyRows(draftRows, activeSector ? [activeSector.code] : []), [activeSector, draftRows]);
  const diff = useMemo(() => shiftScheduleDiff(originalRows, draftRows), [draftRows, originalRows]);
  const fullDraft = useMemo(() => replaceSectorRows(allRows, selectedCode, draftRows), [allRows, draftRows, selectedCode]);
  const fullIssues = useMemo(() => validateWeeklyRows(fullDraft, (sectors ?? []).filter((sector) => !sector.deletedAt).map((sector) => sector.code)), [fullDraft, sectors]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setBusy(true); setError(undefined);
      try {
        const [available, current] = await Promise.all([sectorsService.list(true), shiftsService.download().catch(async (cause: unknown) => {
          if (cause instanceof ApiError && cause.status === 404) return shiftsService.template().then((value) => ({ value, source: "template" as const }));
          throw cause;
        })]);
        const currentPayload = typeof current === "string" ? { value: current, source: "current" as const } : current;
        const parsed = parseShiftCsv(currentPayload.value);
        if (cancelled) return;
        if (parsed.issues.length > 0) { setError("A configuração vigente não pôde ser interpretada: " + parsed.issues.map(issueLabel).join("; ")); return; }
        const active = available.filter((sector) => !sector.deletedAt);
        const preferred = initialSectorId ? available.find((sector) => sector.id === initialSectorId) : undefined;
        const sector = preferred ?? active.find((candidate) => parsed.rows.some((row) => row.sectorCode === candidate.code)) ?? active[0];
        const sectorRows = sector ? parsed.rows.filter((row) => row.sectorCode === sector.code) : [];
        setSectors(available); setAllRows(parsed.rows); setSelectedCode(sector?.code ?? ""); setOriginalRows(sectorRows); setDraftRows(sectorRows); setSource(currentPayload.source);
      } catch (cause) { if (!cancelled) setError(errorMessage(cause)); }
      finally { if (!cancelled) setBusy(false); }
    };
    void load();
    return () => { cancelled = true; };
  }, [initialSectorId]);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    const navigate = (event: Event) => { event.preventDefault(); pendingNavigation.current = (event as CustomEvent<{ proceed?: () => void }>).detail?.proceed ?? null; setLeavePrompt(true); };
    window.addEventListener("beforeunload", warn);
    window.addEventListener("fhdod:beforeNavigate", navigate);
    return () => { window.removeEventListener("beforeunload", warn); window.removeEventListener("fhdod:beforeNavigate", navigate); };
  }, [dirty]);

  const selectSector = (code: string) => {
    if (code === selectedCode) return;
    if (dirty && !window.confirm("Há alterações pendentes. Trocar de setor e descartá-las?")) return;
    const rows = allRows.filter((row) => row.sectorCode === code);
    setSelectedCode(code); setOriginalRows(rows); setDraftRows(rows); setMessage(undefined); setError(undefined);
  };
  const updateDraft = (rows: WeeklyShiftRow[]) => { setDraftRows(rows); setMessage(undefined); setError(undefined); };
  const openEditor = (row?: WeeklyShiftRow, dayOfWeek = row?.dayOfWeek ?? 1) => { setEditor({ row, dayOfWeek, name: row?.name ?? "", startTime: row?.startTime ?? "08:00", endTime: row?.endTime ?? "17:00" }); setEditorError(undefined); };
  const saveEditor = (event: FormEvent) => {
    event.preventDefault();
    if (!editor || !activeSector) return;
    const next: WeeklyShiftRow = { id: editor.row?.id ?? nextRowId(draftRows), sectorCode: activeSector.code, sectorName: activeSector.name, name: editor.name.trim(), startTime: editor.startTime, endTime: editor.endTime, dayOfWeek: editor.dayOfWeek, closed: editor.name.trim() === "FECHADO" };
    const candidate = editor.row ? draftRows.map((row) => row.id === editor.row?.id ? next : row) : [...draftRows, next];
    const issues = validateWeeklyRows(candidate, [activeSector.code]);
    const ownIssue = issues.find((issue) => issue.rowId === next.id || (issue.dayOfWeek === next.dayOfWeek && issue.sectorCode === next.sectorCode));
    if (ownIssue) { setEditorError(issueLabel(ownIssue)); return; }
    updateDraft(candidate); setEditor(null);
  };
  const removeFromEditor = () => { if (!editor?.row) return; updateDraft(draftRows.filter((row) => row.id !== editor.row?.id)); setEditor(null); };
  const copyDay = (event: FormEvent) => {
    event.preventDefault();
    if (copySource === null || copyTargets.length === 0) return;
    const sourceRows = draftRows.filter((row) => row.dayOfWeek === copySource);
    const targetSet = new Set(copyTargets);
    const retained = draftRows.filter((row) => !targetSet.has(row.dayOfWeek));
    const copied = copyTargets.flatMap((day) => sourceRows.map((row) => ({ ...row, id: nextRowId(draftRows, "copy"), dayOfWeek: day })));
    updateDraft([...retained, ...copied]); setCopySource(null); setCopyTargets([]);
  };
  const closeDay = (day: number) => {
    if (!activeSector || !window.confirm(`Marcar ${dayLabel(day)} como fechado? As faixas desse dia serão removidas do rascunho.`)) return;
    updateDraft([...draftRows.filter((row) => row.dayOfWeek !== day), { id: nextRowId(draftRows, "closed"), sectorCode: activeSector.code, sectorName: activeSector.name, name: "FECHADO", startTime: "00:00", endTime: "00:00", dayOfWeek: day, closed: true }]);
  };
  const discard = () => { if (!dirty || window.confirm("Descartar todas as alterações locais?")) { setDraftRows(originalRows); setMessage("Alterações locais descartadas."); setError(undefined); } };
  const publish = async () => {
    if (!activeSector || !dirty) return;
    if (fullIssues.length > 0) { setError("Corrija os problemas antes de publicar."); return; }
    setReviewOpen(false); setBusy(true); setError(undefined); setMessage(undefined);
    try {
      const result = await shiftsService.importFile(new TextEncoder().encode(serializeShiftCsv(fullDraft)));
      const parsed = parseShiftCsv(serializeShiftCsv(fullDraft));
      const selected = parsed.rows.filter((row) => row.sectorCode === activeSector.code);
      setAllRows(parsed.rows); setOriginalRows(selected); setDraftRows(selected); setSource("current"); setMessage(`Configuração publicada como versão ${result.versionId}.`);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) setError("A configuração vigente mudou durante a publicação. O rascunho local foi preservado; recarregue os dados e revise antes de tentar novamente.");
      else setError(cause instanceof ApiError ? cause.message : "Não foi possível publicar a configuração.");
    } finally { setBusy(false); }
  };
  const leaveWithoutSaving = () => { const proceed = pendingNavigation.current; pendingNavigation.current = null; setLeavePrompt(false); proceed?.(); };

  if (busy && !sectors) return <LoadingState />;
  if (error && !sectors) return <ErrorState />;
  if (!sectors) return <LoadingState />;
  if (!activeSector) return <EmptyState title="Nenhum setor disponível">Cadastre ou ative um setor para configurar seus turnos.</EmptyState>;

  const currentVersionLabel = source === "template" ? "sem versão vigente · modelo carregado" : "metadado não disponível no backend";
  return <section className="fhdod-shifts-page">
    <div className="fhdod-page-heading"><div><p className="eyebrow">Administração</p><h1>Turnos</h1><p>Edite a semana recorrente do setor e publique a configuração completa quando estiver validada.</p></div><div className="fhdod-editor-heading-actions"><Button type="button" variant="secondary" onClick={() => openEditor()}>Adicionar turno</Button><Button type="button" variant="tertiary" onClick={() => setHistoryOpen(true)}>Histórico</Button></div></div>
    {message && <Alert tone="success">{message}</Alert>}
    {error && <Alert tone="danger">{error}</Alert>}
    {dirty && <Alert tone="warning"><strong>Alterações pendentes.</strong> Elas estão somente neste navegador e ainda não foram publicadas.</Alert>}
    <section className="fhdod-profile-card fhdod-shifts-toolbar"><label className="fhdod-sector-selector" htmlFor="shift-sector"><span>Setor</span><select id="shift-sector" className="form-select" value={selectedCode} onChange={(event) => selectSector(event.target.value)}>{sectors.map((sector) => <option key={sector.id} value={sector.code} disabled={!!sector.deletedAt}>{sector.name} ({sector.code}){sector.deletedAt ? " · inativo" : ""}</option>)}</select></label><div className="fhdod-shift-metadata"><span>Versão publicada</span><strong>{currentVersionLabel}</strong><small>Última publicação: não informada pelo contrato atual</small></div><div className="fhdod-shift-actions"><Button type="button" variant="tertiary" disabled={!dirty || busy} onClick={discard}>Descartar</Button><Button type="button" disabled={!dirty || busy} loading={busy} onClick={() => setReviewOpen(true)}>Revisar e publicar</Button></div></section>
    <div className="fhdod-shift-legend" aria-label="Legenda do calendário"><span><i className="legend-swatch configured" />Turno configurado</span><span><i className="legend-swatch closed" />Dia fechado</span><span><i className="legend-swatch pending" />Alteração pendente</span><span><i className="legend-swatch conflict" />Conflito de horário</span></div>
    <div className="fhdod-calendar-toolbar"><p className="small text-secondary mb-0">Semana recorrente · eixo de 00:00 a 24:00. Áreas sem bloco representam períodos sem cobertura declarada.</p><div className="d-flex flex-wrap gap-2"><Button type="button" variant="secondary" onClick={() => { setCopySource(1); setCopyTargets([]); }}>Copiar dia</Button>{WEEK_DAYS.map((day) => <Button key={day.value} type="button" variant="tertiary" onClick={() => closeDay(day.value)}>Fechar {day.shortLabel}</Button>)}</div></div>
    <CalendarGrid rows={draftRows} issues={localIssues} onEdit={(row) => openEditor(row)} />
    {localIssues.length > 0 && <section className="fhdod-profile-card fhdod-shift-validation"><h2>Validação local</h2><p>Corrija os conflitos antes de publicar. A validação do backend continua sendo a autoridade final.</p><ul>{localIssues.map((issue, index) => <li key={`${issue.reason}-${issue.rowId ?? ""}-${index}`}>{issueLabel(issue)}</li>)}</ul></section>}
    <section className="fhdod-profile-card fhdod-shift-list"><h2>Faixas do setor</h2><p className="text-secondary">Lista alternativa para edição por teclado e telas menores.</p>{draftRows.length === 0 ? <p>Nenhuma configuração para este setor.</p> : <div className="table-responsive"><table className="table mb-0"><thead><tr><th>Dia</th><th>Turno</th><th>Horário</th><th><span className="visually-hidden">Ação</span></th></tr></thead><tbody>{[...draftRows].sort((left, right) => left.dayOfWeek - right.dayOfWeek || left.startTime.localeCompare(right.startTime)).map((row) => <tr key={row.id}><td>{dayLabel(row.dayOfWeek)}</td><td>{row.name}</td><td>{row.startTime}–{row.endTime}{row.endTime < row.startTime ? " · dia seguinte" : ""}</td><td><Button type="button" variant="tertiary" onClick={() => openEditor(row)}>Editar</Button></td></tr>)}</tbody></table></div>}</section>
    <BaseModal open={editor !== null} title={editor?.row ? "Editar turno" : "Adicionar turno"} onRequestClose={() => setEditor(null)} busy={busy}><form className="mt-3" onSubmit={saveEditor}>{editorError && <Alert tone="danger">{editorError}</Alert>}<FormField label="Nome do turno" value={editor?.name ?? ""} onChange={(event) => setEditor((current) => current ? { ...current, name: event.target.value } : current)} required /><label className="form-label" htmlFor="shift-day">Dia da semana</label><select id="shift-day" className="form-select mb-3" value={editor?.dayOfWeek ?? 1} onChange={(event) => setEditor((current) => current ? { ...current, dayOfWeek: Number(event.target.value) } : current)}>{WEEK_DAYS.map((day) => <option key={day.value} value={day.value}>{day.label}</option>)}</select><div className="row g-3 mb-3"><div className="col"><label className="form-label" htmlFor="shift-start">Início</label><input id="shift-start" className="form-control" type="time" value={editor?.startTime ?? "08:00"} onChange={(event) => setEditor((current) => current ? { ...current, startTime: event.target.value } : current)} required /></div><div className="col"><label className="form-label" htmlFor="shift-end">Fim</label><input id="shift-end" className="form-control" type="time" value={editor?.endTime ?? "17:00"} onChange={(event) => setEditor((current) => current ? { ...current, endTime: event.target.value } : current)} required /></div></div><p className="small text-secondary">Para um turno noturno, informe um fim anterior ao início. Use o nome <code>FECHADO</code> e 00:00–00:00 para fechar o dia.</p><div className="d-flex flex-wrap gap-2"><Button type="submit">Confirmar no rascunho</Button>{editor?.row && <Button type="button" variant="destructive" onClick={removeFromEditor}>Remover turno</Button>}</div></form></BaseModal>
    <BaseModal open={copySource !== null} title="Copiar configuração de um dia" onRequestClose={() => setCopySource(null)}><form className="mt-3" onSubmit={copyDay}><label className="form-label" htmlFor="copy-source">Copiar de</label><select id="copy-source" className="form-select mb-3" value={copySource ?? 1} onChange={(event) => setCopySource(Number(event.target.value))}>{WEEK_DAYS.map((day) => <option key={day.value} value={day.value}>{day.label}</option>)}</select><fieldset><legend className="form-label">Para os dias</legend>{WEEK_DAYS.filter((day) => day.value !== copySource).map((day) => <label className="form-check d-block" key={day.value}><input className="form-check-input" type="checkbox" checked={copyTargets.includes(day.value)} onChange={(event) => setCopyTargets((current) => event.target.checked ? [...current, day.value] : current.filter((value) => value !== day.value))} /><span className="form-check-label">{day.label}</span></label>)}</fieldset><Button className="mt-3" type="submit" disabled={copyTargets.length === 0}>Copiar para o rascunho</Button></form></BaseModal>
    <BaseModal open={reviewOpen} title="Revisar publicação" onRequestClose={() => setReviewOpen(false)} busy={busy}><div className="mt-3"><p>A publicação terá efeito imediato para novas avaliações. Avaliações anteriores preservam seus vínculos históricos.</p><ul><li>{diff.added.length} turno(s) adicionado(s)</li><li>{diff.changed.length} turno(s) modificado(s)</li><li>{diff.removed.length} turno(s) removido(s)</li></ul>{[...diff.added, ...diff.removed].length > 0 && <details><summary>Ver alterações</summary><ul>{diff.added.map((row) => <li key={`add-${row.id}`}>Adicionado: {dayLabel(row.dayOfWeek)} · {rowText(row)}</li>)}{diff.removed.map((row) => <li key={`remove-${row.id}`}>Removido: {dayLabel(row.dayOfWeek)} · {rowText(row)}</li>)}{diff.changed.map((change) => <li key={`change-${change.before.id}`}>Modificado: {dayLabel(change.after.dayOfWeek)} · {rowText(change.before)} → {rowText(change.after)}</li>)}</ul></details>}{fullIssues.length > 0 && <Alert tone="danger">Há erros na configuração completa. Corrija-os antes de publicar.</Alert>}<p className="small text-secondary">O backend atual aceita a publicação por CSV e não oferece precondição de versão; a configuração completa será enviada em uma única operação.</p><div className="d-flex flex-wrap gap-2"><Button type="button" variant="secondary" onClick={() => setReviewOpen(false)}>Voltar</Button><Button type="button" disabled={fullIssues.length > 0 || busy} loading={busy} onClick={() => { void publish(); }}>Confirmar publicação</Button></div></div></BaseModal>
    <BaseModal open={historyOpen} title="Histórico de configurações" onRequestClose={() => setHistoryOpen(false)}><div className="mt-3"><Alert tone="info">O backend atual não disponibiliza uma consulta de versões, responsável, origem ou resumo de mudanças para a planilha de turnos.</Alert><p>As versões continuam preservadas no backend para uso histórico das avaliações. Consulte a auditoria do sistema ou exporte a configuração vigente para revisão.</p></div></BaseModal>
    <BaseModal open={leavePrompt && dirty} title="Alterações pendentes" onRequestClose={() => { pendingNavigation.current = null; setLeavePrompt(false); }}><div className="mt-3"><p>Há alterações locais que ainda não foram publicadas. Se sair agora, elas serão perdidas.</p><div className="d-flex flex-wrap gap-2"><Button type="button" variant="secondary" onClick={() => { pendingNavigation.current = null; setLeavePrompt(false); }}>Continuar editando</Button><Button type="button" variant="destructive" onClick={leaveWithoutSaving}>Sair e descartar</Button></div></div></BaseModal>
  </section>;
}

export function shiftDiffSummary(diff: ShiftScheduleDiff) {
  return `${diff.added.length} adicionados, ${diff.changed.length} modificados, ${diff.removed.length} removidos`;
}
