import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { BaseModal } from "../../components/ui/BaseModal";
import { Button } from "../../components/ui/Button";
import { Alert } from "../../components/ui/Feedback";
import { ApiError } from "../../services/http";
import { sectorsService } from "../sectors/sectors";
import { parseShiftCsv, shiftScheduleDiff, shiftsService, validateWeeklyRows, WEEK_DAYS, type ShiftScheduleDiff, type ShiftSheetIssue, type WeeklyShiftRow } from "./shifts";

function downloadText(filename: string, content: string) { const blob = new Blob([content], { type: "text/csv;charset=utf-8" }); const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url); }
function SheetIcon({ kind }: { kind: "download" | "upload" }) { return <svg className="fhdod-action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{kind === "download" ? <><path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 20h16"/></> : <><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 20h16"/></>}</svg>; }
const rowIdentity = (row: WeeklyShiftRow) => `${row.sectorCode}:${row.dayOfWeek}:${row.name}:${row.startTime}:${row.endTime}`;
const comparableRows = (rows: readonly WeeklyShiftRow[]) => rows.map((row) => ({ ...row, id: rowIdentity(row) }));
const issueText = (issue: ShiftSheetIssue) => `${issue.line ? `Linha ${issue.line}: ` : ""}${issue.sectorCode ? `${issue.sectorCode}: ` : ""}${issue.message ?? issue.reason}`;

interface SheetPreview { bytes: Uint8Array; issues: ShiftSheetIssue[]; diff: ShiftScheduleDiff; affectedSectors: string[]; }

export function ShiftSheetsPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<SheetPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [issues, setIssues] = useState<ShiftSheetIssue[]>([]);
  const [message, setMessage] = useState<string>();
  const [reviewOpen, setReviewOpen] = useState(false);

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] ?? null;
    setFile(selected); setPreview(null); setError(undefined); setIssues([]); setMessage(undefined);
    if (!selected) return;
    setBusy(true);
    try {
      const bytes = new Uint8Array(await selected.arrayBuffer());
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      const parsed = parseShiftCsv(text);
      const sectors = await sectorsService.list();
      const encodingIssues = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? [] : [{ reason: "arquivo deve usar UTF-8 com BOM" }];
      const localIssues = [...encodingIssues, ...parsed.issues, ...validateWeeklyRows(parsed.rows, sectors.filter((sector) => !sector.deletedAt).map((sector) => sector.code))];
      let currentRows: WeeklyShiftRow[] = [];
      try { currentRows = parseShiftCsv(await shiftsService.download()).rows; } catch (cause) { if (!(cause instanceof ApiError && cause.status === 404)) throw cause; }
      const diff = shiftScheduleDiff(comparableRows(currentRows), comparableRows(parsed.rows));
      setIssues(localIssues); setPreview({ bytes, issues: localIssues, diff, affectedSectors: [...new Set(parsed.rows.map((row) => row.sectorCode))] });
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Não foi possível validar a planilha localmente.");
    } finally { setBusy(false); }
  };
  const download = async (template: boolean) => { setBusy(true); setError(undefined); setIssues([]); try { const content = template ? await shiftsService.template() : await shiftsService.download(); downloadText(template ? "modelo-horarios.csv" : "planilha-horarios.csv", content); } catch (cause) { setError(cause instanceof ApiError ? cause.message : "Não foi possível baixar a planilha."); } finally { setBusy(false); } };
  const publish = async () => {
    if (!file || !preview) return;
    setBusy(true); setError(undefined); setMessage(undefined);
    try {
      const result = await shiftsService.importFile(preview.bytes);
      setMessage(`Planilha publicada como versão ${result.versionId}.`); setFile(null); setPreview(null); setIssues(result.warnings); if (inputRef.current) inputRef.current.value = "";
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) setError("A configuração vigente mudou desde a revisão. Selecione o arquivo novamente para repetir a validação.");
      else if (cause instanceof ApiError) { setError(cause.message); if (cause.code === "INVALID_SHIFT_SHEET") setIssues((cause.details as ShiftSheetIssue[] | undefined) ?? []); }
      else setError("Não foi possível importar a planilha.");
    } finally { setBusy(false); }
  };
  const submit = (event: FormEvent) => { event.preventDefault(); if (!file || !preview) { setError("Selecione uma planilha e aguarde a validação."); return; } if (preview.issues.length > 0) { setError("Corrija os erros da revisão antes de publicar."); return; } setReviewOpen(true); };
  return <section><div className="fhdod-page-heading"><div><p className="eyebrow">Administração</p><h1>Planilhas de turnos</h1><p>Importe a configuração completa ou use o calendário semanal para editar um setor.</p></div><a className="btn fhdod-button fhdod-button--secondary" href="/turnos">Abrir calendário semanal</a></div>{message && <Alert tone="success">{message}</Alert>}{error && <Alert tone="danger">{error}</Alert>}<div className="fhdod-sheet-actions mb-3"><Button type="button" variant="secondary" loading={busy} onClick={() => { void download(true); }}><SheetIcon kind="download"/>Baixar modelo</Button><Button type="button" variant="secondary" loading={busy} onClick={() => { void download(false); }}><SheetIcon kind="download"/>Baixar vigente</Button></div>{issues.length > 0 && <Alert tone="warning"><strong>Validação local:</strong><ul className="mb-0">{issues.map((issue, index) => <li key={`${issue.line ?? ""}-${issue.sectorCode ?? ""}-${index}`}>{issueText(issue)}</li>)}</ul></Alert>}<form className="fhdod-profile-card" onSubmit={submit}><label className="form-label" htmlFor="shift-sheet-file">Arquivo CSV</label><input ref={inputRef} id="shift-sheet-file" className="form-control mb-3" type="file" accept=".csv,text/csv" onChange={(event) => { void choose(event); }} required />{file && <p className="small text-secondary">Selecionado: {file.name} · {(file.size / 1024).toFixed(1)} KB. Formato esperado: UTF-8 com BOM, separador ; e sete dias por setor.</p>}<Alert tone="info">A validação local mostra erros e diferenças antes do envio. O backend atual valida e publica o CSV em uma única operação.</Alert>{preview && <div className="fhdod-sheet-review"><h2>Revisão da planilha</h2><p><strong>{preview.affectedSectors.length}</strong> setor(es) afetado(s): {preview.affectedSectors.join(", ") || "nenhum"}.</p><p>{preview.diff.added.length} faixa(s) adicionada(s), {preview.diff.changed.length} modificada(s) e {preview.diff.removed.length} removida(s).</p><p className="small text-secondary">A revisão fica vinculada ao arquivo selecionado. Escolher outro arquivo exige nova validação.</p></div>}<Button type="submit" loading={busy} disabled={!file || !preview || preview.issues.length > 0}><SheetIcon kind="upload"/>Revisar e publicar</Button></form><BaseModal open={reviewOpen} title="Confirmar publicação da planilha" onRequestClose={() => setReviewOpen(false)} busy={busy}><div className="mt-3"><p>A planilha será publicada imediatamente e substituirá a configuração vigente. Avaliações históricas preservam seus vínculos.</p><p>Resumo: {preview?.diff.added.length ?? 0} adicionadas, {preview?.diff.changed.length ?? 0} modificadas e {preview?.diff.removed.length ?? 0} removidas.</p><div className="d-flex flex-wrap gap-2"><Button type="button" variant="secondary" onClick={() => setReviewOpen(false)}>Voltar</Button><Button type="button" onClick={() => { setReviewOpen(false); void publish(); }}>Confirmar publicação</Button></div></div></BaseModal></section>;
}

export function shiftSheetWeekdayLabel(day: number) { return WEEK_DAYS.find((item) => item.value === day)?.label ?? `Dia ${day}`; }
