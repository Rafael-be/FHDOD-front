import { useEffect, useState, type FormEvent } from "react";
import { Button } from "../../components/ui/Button";
import { Alert, LoadingState } from "../../components/ui/Feedback";
import { ApiError } from "../../services/http";
import { sectorsService, type Sector } from "../sectors/sectors";
import { questionsService } from "./questions";

export function QuestionCreationPage({ type, onDone }: { type: "standard" | "nps"; onDone: () => void }) {
  const [sectors, setSectors] = useState<Sector[] | null>(null); const [text, setText] = useState(""); const [scope, setScope] = useState<"all_sectors" | "selected_sectors">("all_sectors"); const [sectorIds, setSectorIds] = useState<number[]>([]); const [replaceGlobal, setReplaceGlobal] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState<string>();
  useEffect(() => { sectorsService.list().then(setSectors).catch(() => setError("Não foi possível carregar os setores.")); }, []);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) { setError("Informe o texto da pergunta."); return; }
    if (scope === "selected_sectors" && sectorIds.length === 0) { setError("Selecione ao menos um setor."); return; }
    setBusy(true);
    setError(undefined);
    try {
      const input = { text: text.trim(), scope, sectorIds: scope === "all_sectors" ? [] : sectorIds };
      if (type === "nps") await questionsService.createNps({ ...input, replaceGlobal });
      else await questionsService.createStandard(input);
      onDone();
    } catch (cause) {
      const apiError = cause instanceof ApiError ? cause : undefined;
      setError(apiError?.code === "NPS_GLOBAL_ALREADY_EXISTS" ? "Já existe um NPS global ativo; revise a configuração vigente." : apiError?.message ?? "Não foi possível salvar a pergunta.");
    } finally {
      setBusy(false);
    }
  };
  if (!sectors && error) return <Alert tone="danger">{error}</Alert>;
  if (!sectors) return <LoadingState />; const isNps = type === "nps";
  return <section><div className="fhdod-page-heading"><div><p className="eyebrow">Avaliações</p><h1>{isNps ? "Novo NPS" : "Nova pergunta padrão"}</h1><p>Cadastro no catálogo. Revise o rascunho do setor e publique manualmente.</p></div></div>{error && <Alert tone="danger">{error}</Alert>}<form className="fhdod-profile-card fhdod-question-creator" onSubmit={submit}><label className="form-label" htmlFor="question-text">Pergunta</label><textarea id="question-text" className="form-control mb-3" rows={4} maxLength={2000} value={text} onChange={(event) => setText(event.target.value)} required /><fieldset className="fhdod-choice-group mb-3"><legend className="fs-6">Abrangência</legend><label className="fhdod-choice-option"><input type="radio" checked={scope === "all_sectors"} onChange={() => setScope("all_sectors")} /> Todos os setores ativos</label><label className="fhdod-choice-option"><input type="radio" checked={scope === "selected_sectors"} onChange={() => setScope("selected_sectors")} /> Setores selecionados</label></fieldset>{scope === "selected_sectors" && <fieldset className="fhdod-choice-group mb-3"><legend className="fs-6">Setores</legend><div className="fhdod-sector-choice-grid">{sectors.filter((sector) => !sector.deletedAt).map((sector) => <label className="fhdod-choice-option" key={sector.id}><input type="checkbox" checked={sectorIds.includes(sector.id)} onChange={() => setSectorIds((current) => current.includes(sector.id) ? current.filter((id) => id !== sector.id) : [...current, sector.id])} /> {sector.name} ({sector.code})</label>)}</div></fieldset>}{isNps && scope === "all_sectors" && <label className="fhdod-choice-option mb-3"><input type="checkbox" checked={replaceGlobal} onChange={(event) => setReplaceGlobal(event.target.checked)} /> Substituir NPS global atual no catálogo</label>}<div className="fhdod-question-creator-actions"><Button type="button" variant="tertiary" onClick={onDone}>Cancelar</Button><Button type="submit" loading={busy}>Cadastrar no catálogo</Button></div></form></section>;
}
