import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "../../components/ui/Button";
import { BaseModal } from "../../components/ui/BaseModal";
import { Alert, EmptyState, ErrorState, LoadingState } from "../../components/ui/Feedback";
import { ApiError } from "../../services/http";
import { sectorsService, type Sector } from "../sectors/sectors";
import { formDraftService, normalizeDraftItems, readinessFingerprint, type DraftItem, type DraftReadiness, type FormDraft, type FormVersion, type VersionDetail } from "./formDraft";
import { questionsService, type CatalogQuestion } from "./questions";
import { SectorQrDialog } from "../sectors/SectorQrDialog";

const requirementNames: Record<string, string> = {
  shift_ranges: "planilha de turnos", nps: "pergunta NPS", standard_questions: "pergunta padrão",
};
const requirement = (value: string) => requirementNames[value] ?? value;
const errorMessage = (cause: unknown) => cause instanceof ApiError ? cause.message : "Não foi possível concluir a operação.";
const formatPublishedAt = (value: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));

export function SectorQuestionsPage({ sectorId }: { sectorId: number; canManageStandards?: boolean }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<FormDraft | null>(null);
  const [sector, setSector] = useState<Sector | null>(null);
  const [allSectors, setAllSectors] = useState<Sector[]>([]);
  const [items, setItems] = useState<DraftItem[]>([]);
  const [readiness, setReadiness] = useState<DraftReadiness | null>(null);
  const [versions, setVersions] = useState<FormVersion[]>([]);
  const [selectedVersion, setSelectedVersion] = useState<VersionDetail | null>(null);
  const [expandedVersionId, setExpandedVersionId] = useState<number | null>(null);
  const [catalog, setCatalog] = useState<CatalogQuestion[]>([]);
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [sectorQuestionOpen, setSectorQuestionOpen] = useState(false);
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);
  const [readinessKey, setReadinessKey] = useState("");
  const pendingNavigation = useRef<(() => void) | null>(null);

  const load = useCallback(async () => {
    const [state, ready, history, available, sectors] = await Promise.all([
      formDraftService.get(sectorId), formDraftService.readiness(sectorId),
      formDraftService.history(sectorId), questionsService.catalog(sectorId),
      sectorsService.list(),
    ]);
    const catalogItems = [...available.items];
    let loadedPage = available.page;
    while (catalogItems.length < available.total) {
      const next = await questionsService.catalog(sectorId, ++loadedPage);
      if (!next.items.length) break;
      catalogItems.push(...next.items);
    }
    const normalizedItems = normalizeDraftItems(state.items);
    setDraft(state); setSector(sectors.find((item) => item.id === sectorId) ?? null); setAllSectors(sectors); setItems(normalizedItems); setReadiness(ready); setReadinessKey(readinessFingerprint(state.revision, normalizedItems)); setVersions(history);
    setCatalog(catalogItems.filter((item) => !item.deletedAt)); setCatalogPage(loadedPage); setCatalogTotal(available.total);
    setDirty(false); setConflict(false);
  }, [sectorId]);
  useEffect(() => { load().catch((cause) => setError(errorMessage(cause))); }, [load]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    const navigate = (event: Event) => { event.preventDefault(); pendingNavigation.current = (event as CustomEvent<{ proceed?: () => void }>).detail?.proceed ?? null; setShowLeaveConfirm(true); };
    window.addEventListener("beforeunload", warn);
    window.addEventListener("fhdod:beforeNavigate", navigate);
    return () => { window.removeEventListener("beforeunload", warn); window.removeEventListener("fhdod:beforeNavigate", navigate); };
  }, [dirty]);
  const leaveWithoutSaving = () => { const proceed = pendingNavigation.current; pendingNavigation.current = null; setShowLeaveConfirm(false); proceed?.(); };

  const change = (next: DraftItem[]) => { setItems(normalizeDraftItems(next)); setReadiness(null); setReadinessKey(""); setDirty(true); setMessage(undefined); };
  const move = (index: number, delta: number) => {
    const copy = [...items]; const target = index + delta;
    if (target < 0 || target >= copy.length || copy[index].isNps || copy[target].isNps) return;
    [copy[index], copy[target]] = [copy[target], copy[index]]; change(copy);
  };
  const run = async (operation: () => Promise<void>) => {
    setBusy(true); setError(undefined); setMessage(undefined);
    try { await operation(); }
    catch (cause) {
      const apiError = cause instanceof ApiError ? cause : null;
      if (apiError?.code === "DRAFT_CONFLICT") setConflict(true);
      if (apiError?.code === "FORM_NOT_READY") {
        const details = apiError.details as { missingRequirements?: string[] } | undefined;
        setError(details?.missingRequirements?.map(requirement).join(", ") ?? apiError.message);
      } else setError(errorMessage(cause));
    } finally { setBusy(false); }
  };
  const save = () => run(async () => {
    if (!draft) return;
    const result = await formDraftService.save(sectorId, draft.revision, items);
    await load(); setMessage(result.draftStatus === "drafting" ? "Rascunho salvo. A versão publicada não mudou." : "A composição é igual à versão atual.");
  });
  const discard = () => run(async () => {
    if (!draft || !window.confirm("Descartar todas as alterações do rascunho deste setor?")) return;
    if (dirty) { await load(); setMessage("Alterações locais descartadas."); return; }
    await formDraftService.discard(sectorId, draft.revision); await load(); setMessage("Rascunho descartado.");
  });
  const publish = () => run(async () => {
    if (!draft || dirty || draft.draftStatus !== "drafting") return;
    const result = await formDraftService.publish(sectorId, draft.revision);
    setPublishConfirmOpen(false); await load();
    if (result.published) {
      await queryClient.invalidateQueries({ queryKey: ["analytics-overview"], refetchType: "none" });
      await queryClient.invalidateQueries({ queryKey: ["analytics-dropouts"], refetchType: "none" });
    }
    setMessage(result.published ? `Versão ${result.versionNumber} publicada.` : "Nenhuma mudança na versão publicada.");
  });
  const restore = (versionId: number) => run(async () => {
    if (!draft || dirty || !window.confirm("Copiar esta versão histórica para o rascunho? A publicação continuará manual.")) return;
    await formDraftService.restore(sectorId, versionId, draft.revision); await load();
    setSelectedVersion(null); setMessage("Versão copiada para o rascunho. Revise e publique quando estiver pronta.");
  });
  const addCatalog = (question: CatalogQuestion) => {
    if (items.some((item) => item.questionId === question.id)) return;
    const versionId = question.questionVersionId ?? question.versionId;
    if (!versionId) { setError("O catálogo não informou o ID da versão da pergunta. Consulte a integração do backend."); return; }
    const entry: DraftItem = { questionId: question.id, sourceQuestionVersionId: versionId, questionKind: "standard", isNps: question.isNps, text: question.text, position: items.length + 1 };
    change(question.isNps ? [...items.filter((item) => !item.isNps), entry] : [...items.filter((item) => !item.isNps), entry, ...items.filter((item) => item.isNps)]);
  };
  const closeSectorQuestion = () => { setSectorQuestionOpen(false); setText(""); };
  const addSectorQuestion = () => {
    if (!text.trim() || busy) return;
    change([...items.filter((item) => !item.isNps), { questionId: null, sourceQuestionVersionId: null, questionKind: "sector", isNps: false, text: text.trim(), position: items.length + 1, canEditContent: true }, ...items.filter((item) => item.isNps)]);
    closeSectorQuestion();
  };
  if (error && !draft) return <ErrorState />;
  if (!draft) return <LoadingState />;
  const available = catalog.filter((question) => !items.some((item) => item.questionId === question.id));
  const sharedChanges = items.flatMap(item => {
    const original = catalog.find(question => question.id === item.questionId);
    return original && original.scope !== "sector_only" && original.text.trim() !== item.text.trim() ? [original] : [];
  });
  return <section>
    <div className="fhdod-editor-intro"><div className="fhdod-page-heading"><div><p className="eyebrow">Setor {sectorId}</p><h1>Editor do formulário</h1>
      <p>Vigente: {draft.publishedVersionId ? `versão ID ${draft.publishedVersionId}` : "sem publicação"} · Rascunho: {draft.draftStatus === "drafting" ? `revisão ${draft.revision}` : "nenhum"}</p>
    </div><div className="fhdod-editor-heading-actions">{sector && <Button type="button" variant="secondary" onClick={() => setSectorQuestionOpen(true)}>Pergunta setorial</Button>}{sector && draft.publishedVersionId && <Button type="button" variant="secondary" onClick={() => setQrOpen(true)}>QR Code</Button>}</div></div></div>
    <p className="text-secondary">Setor selecionado: <strong>{sector?.name ?? sectorId}</strong>{sector?.code ? ` (${sector.code})` : ""}</p>
    {message && <Alert tone="success">{message}</Alert>}
    {error && <Alert tone="danger">{error}</Alert>}
    {conflict && <Alert tone="warning">Outra alteração foi salva. Sua edição local continua na tela. <Button type="button" variant="secondary" onClick={() => { if (window.confirm("Descartar a edição local e carregar a revisão mais recente?")) void load().catch((cause) => setError(errorMessage(cause))); }}>Recarregar revisão</Button></Alert>}
    {dirty && <Alert tone="warning">Há alterações locais ainda não salvas.</Alert>}
    <section className="fhdod-profile-card mb-3"><h2 className="h5">Composição candidata</h2>
      {!items.length && <EmptyState title="Sem perguntas">Adicione uma pergunta para preparar o formulário.</EmptyState>}
      {items.map((item, index) => <div className="border-bottom py-3" key={item.questionId ?? `new-${index}`}>
        <div className="d-flex justify-content-between gap-2"><strong>{index + 1}. {item.isNps ? "NPS" : item.questionKind === "standard" ? "Padrão" : "Setorial"}</strong>
          <div className="d-flex flex-wrap gap-1"><Button type="button" variant="tertiary" disabled={busy || item.isNps || index === 0} aria-label={`Subir pergunta ${index + 1}`} onClick={() => move(index, -1)}>↑</Button>
            <Button type="button" variant="tertiary" disabled={busy || item.isNps || index === items.length - 1 || items[index + 1]?.isNps} aria-label={`Descer pergunta ${index + 1}`} onClick={() => move(index, 1)}>↓</Button>
            <Button type="button" variant="destructive" disabled={busy} onClick={() => change(items.filter((_, position) => position !== index))}>Remover</Button></div></div>
        <label className="form-label" htmlFor={`draft-question-${index}`}>Texto da pergunta</label>
        <textarea id={`draft-question-${index}`} className="form-control" maxLength={2000} rows={2} value={item.text} disabled={!item.canEditContent && item.questionId !== null}
          onChange={(event) => change(items.map((existing, position) => position === index ? { ...existing, text: event.target.value } : existing))} />
        {!item.canEditContent && item.questionId !== null && <small className="text-secondary">Conteúdo protegido: {item.isNps ? "o NPS global não pode ser editado neste formulário." : "esta é uma pergunta global e você não possui permissão para editá-la."}</small>}
      </div>)}
    </section>
    <section className="fhdod-profile-card mb-3"><h2 className="h5">Perguntas disponíveis</h2><p className="text-secondary">Perguntas do catálogo que podem ser adicionadas a este formulário.</p>
      {available.length === 0 ? <p>Nenhum item disponível para associação nesta página do catálogo.</p> : available.map((question) => <div className="d-flex justify-content-between gap-2 border-bottom py-2" key={question.id}><span>{question.text} {question.isNps ? "(NPS)" : ""}</span><Button type="button" variant="secondary" disabled={busy} onClick={() => addCatalog(question)}>Associar</Button></div>)}
      {catalogPage * 100 < catalogTotal && <Button type="button" variant="tertiary" disabled={busy} onClick={() => { void run(async () => { const next = catalogPage + 1; const result = await questionsService.catalog(sectorId, next); setCatalog((current) => [...current, ...result.items.filter((item) => !item.deletedAt)]); setCatalogPage(next); setCatalogTotal(result.total); }); }}>Carregar mais perguntas</Button>}
    </section>
    <div className="fhdod-editor-actions d-flex flex-wrap gap-2 mb-3"><Button type="button" variant="secondary" disabled={busy || readinessKey === readinessFingerprint(draft.revision, items)} onClick={() => { void run(async () => { setReadiness(await formDraftService.readiness(sectorId)); setReadinessKey(readinessFingerprint(draft.revision, items)); }); }}>Verificar prontidão</Button>
      <Button type="button" variant="secondary" loading={busy} disabled={!dirty || conflict} onClick={() => { void save(); }}>Salvar rascunho</Button>
      <Button type="button" variant="tertiary" disabled={busy || (draft.draftStatus !== "drafting" && !dirty)} onClick={() => { void discard(); }}>Descartar</Button>
      <Button type="button" disabled={busy || dirty || conflict || draft.draftStatus !== "drafting" || readiness?.status !== "active"} onClick={() => setPublishConfirmOpen(true)}>Publicar</Button></div>
    {readiness && <Alert tone={readiness.status === "active" ? "success" : "warning"}>{readiness.status === "active" ? "Configuração pronta para publicação." : `Pendente: ${readiness.missingRequirements.map(requirement).join(", ")}`}</Alert>}
    <section className="fhdod-profile-card mt-3"><h2 className="h5">Histórico de versões</h2>
      {versions.length === 0 ? <p>Nenhuma versão publicada.</p> : versions.map((version) => <div className="d-flex justify-content-between gap-2 border-bottom py-2" key={version.id}><span>Versão {version.versionNumber}{version.current ? " · vigente" : ""}<small className="d-block text-secondary">Publicada em {formatPublishedAt(version.publishedAt)}</small></span><Button type="button" variant="tertiary" aria-expanded={expandedVersionId === version.id} onClick={() => { if (expandedVersionId === version.id) { setExpandedVersionId(null); setSelectedVersion(null); return; } void run(async () => { setSelectedVersion(await formDraftService.version(sectorId, version.id)); setExpandedVersionId(version.id); }); }}>{expandedVersionId === version.id ? "Fechar" : "Visualizar"}</Button></div>)}
      {selectedVersion && expandedVersionId === selectedVersion.versionId && <div className="mt-3"><h3 className="h6">Perguntas da versão {versions.find((version) => version.id === selectedVersion.versionId)?.versionNumber ?? selectedVersion.versionId}</h3><ol>{selectedVersion.items.map((item, index) => <li key={`${item.questionId ?? "new"}-${index}`}>{item.text}</li>)}</ol><Button type="button" disabled={busy || dirty || conflict} onClick={() => { void restore(selectedVersion.versionId); }}>Restaurar para rascunho</Button></div>}
    </section>
    <BaseModal open={sectorQuestionOpen} title="Adicionar pergunta setorial" onRequestClose={closeSectorQuestion}>
      <form onSubmit={(event) => { event.preventDefault(); addSectorQuestion(); }}><label className="form-label" htmlFor="new-sector-question">Texto da pergunta</label><textarea id="new-sector-question" className="form-control" rows={4} maxLength={2000} value={text} onChange={(event) => setText(event.target.value)} /><p className="small text-secondary mt-2">A pergunta será adicionada à composição candidata. Salve o rascunho para mantê-la.</p><div className="d-flex justify-content-end gap-2"><Button type="button" variant="tertiary" onClick={closeSectorQuestion}>Cancelar</Button><Button type="submit" disabled={!text.trim() || busy}>Adicionar ao rascunho</Button></div></form>
    </BaseModal>
    <SectorQrDialog sector={qrOpen ? sector : null} onClose={() => setQrOpen(false)} />
    <BaseModal open={publishConfirmOpen} title={sharedChanges.length ? "Publicar alteração compartilhada?" : "Publicar formulário?"} busy={busy} onRequestClose={() => setPublishConfirmOpen(false)}>
      {sharedChanges.length ? <><p>Esta alteração será aplicada a todos os setores que utilizam as perguntas abaixo. Os formulários publicados desses setores serão atualizados automaticamente.</p><ul>{sharedChanges.map(question => <li key={question.id}>{question.isNps ? "NPS global" : question.scope === "all_sectors" ? "Pergunta global" : "Pergunta compartilhada"}: {question.text}{question.scope === "selected_sectors" && question.associations?.length ? ` · setores vinculados: ${question.associations.map(item => allSectors.find(sector => sector.id === item.sectorId)?.name ?? item.sectorId).join(", ")}` : ""}</li>)}</ul></> : <p>Publicar esta revisão para novas avaliações?</p>}
      <div className="d-flex justify-content-end gap-2"><Button type="button" variant="tertiary" onClick={() => setPublishConfirmOpen(false)}>Cancelar</Button><Button type="button" loading={busy} onClick={() => { void publish(); }}>Confirmar publicação</Button></div>
    </BaseModal>
    <BaseModal open={showLeaveConfirm} title="Alterações não salvas" onRequestClose={() => setShowLeaveConfirm(false)}>
      <p>Você possui alterações no formulário que ainda não foram salvas. Se sair agora, essas alterações serão perdidas.</p>
      <div className="d-flex flex-wrap justify-content-end gap-2"><Button type="button" variant="tertiary" onClick={() => setShowLeaveConfirm(false)}>Continuar editando</Button><Button type="button" variant="destructive" onClick={leaveWithoutSaving}>Sair sem salvar</Button></div>
    </BaseModal>
  </section>;
}
