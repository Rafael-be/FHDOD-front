import { useEffect, useState, type FormEvent } from "react";
import { FhdodLogo } from "../../components/branding/FhdodLogo";
import { Button } from "../../components/ui/Button";
import { Alert, LoadingState } from "../../components/ui/Feedback";
import { ApiError } from "../../services/http";
import { homeSurveysService, type HomePublicForm, type HomeAnswer } from "./homeSurveys";

function explanation(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "INVITE_EXPIRED") return "O prazo de 48 horas deste link terminou.";
    if (error.code === "INVITE_REVOKED") return "Este convite foi revogado.";
    if (error.code === "INVITE_RESPONDED") return "Esta avaliação já foi concluída.";
    if (error.code === "INVITE_NOT_SENT") return "Este link ainda não foi marcado como enviado.";
    if (error.code === "INVITE_INVALID") return "O link de avaliação é inválido.";
    return error.message;
  }
  return "Não foi possível acessar a avaliação. Verifique sua conexão e tente novamente.";
}

export function PublicHomeSurveyPage({ token }: { token: string }) {
  const [form, setForm] = useState<HomePublicForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [answers, setAnswers] = useState<Record<number, number | "skip">>({});
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let active = true;
    homeSurveysService.publicForm(token).then(result => { if (active) { setForm(result); setLoading(false); } })
      .catch(cause => { if (active) { setError(explanation(cause)); setUnavailable(true); setLoading(false); } });
    return () => { active = false; };
  }, [token]);
  const ready = !!form && form.questions.every(question => answers[question.id] !== undefined);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!form || !ready || busy || complete) return;
    setBusy(true); setError("");
    const payload: HomeAnswer[] = form.questions.map(question => {
      const answer = answers[question.id]!;
      return { questionId: question.id, status: answer === "skip" ? "skipped" : "answered", score: answer === "skip" ? null : answer };
    });
    try { await homeSurveysService.submit(token, payload); setComplete(true); }
    catch (cause) {
      setError(explanation(cause));
      if (cause instanceof ApiError && ["INVITE_EXPIRED", "INVITE_REVOKED", "INVITE_RESPONDED"].includes(cause.code ?? "")) setUnavailable(true);
    } finally { setBusy(false); }
  };
  return <main className="fhdod-auth-page fhdod-public-page"><section className="fhdod-profile-card fhdod-public-card">
    <FhdodLogo className="fhdod-public-logo" />
    {loading ? <LoadingState /> : complete ? <><p className="eyebrow">Avaliação concluída</p><h1>Obrigado pela sua participação</h1><p>Suas respostas foram registradas.</p></>
      : unavailable || !form ? <><h1>Avaliação indisponível</h1><Alert tone="danger">{error}</Alert></>
      : <><p className="eyebrow">Avaliação domiciliar</p><h1>{form.campaignName}</h1>
        <p className="text-secondary">Responda até {new Date(form.expiresAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}. Cada setor aparece identificado nas perguntas.</p>
        {error && <Alert tone="danger">{error}</Alert>}
        <form onSubmit={event => { void submit(event); }}>
          {form.questions.map(question => <fieldset className="fhdod-profile-card mb-3" key={question.id}>
            <legend className="fs-6">{question.sectorName} · {question.text}</legend>
            <p className="small text-secondary">Nota de {question.isNps ? "0 a 10" : "1 a 5"}</p>
            <div className="d-flex flex-wrap gap-2" role="radiogroup" aria-label={`${question.sectorName}: ${question.text}`}>
              {Array.from({ length: question.isNps ? 11 : 5 }, (_, index) => index + (question.isNps ? 0 : 1)).map(score =>
                <label className="btn btn-outline-primary" key={score}><input className="me-1" type="radio" name={`question-${question.id}`} value={score}
                  checked={answers[question.id] === score} onChange={() => setAnswers(current => ({ ...current, [question.id]: score }))} />{score}</label>)}
              {question.questionKind === "sector" && !question.isNps && <label className="btn btn-outline-secondary"><input className="me-1" type="radio" name={`question-${question.id}`} value="skip"
                checked={answers[question.id] === "skip"} onChange={() => setAnswers(current => ({ ...current, [question.id]: "skip" }))} />Pular</label>}
            </div>
          </fieldset>)}
          <Button type="submit" loading={busy} disabled={!ready || busy}>Concluir avaliação</Button>
        </form>
      </>}
  </section></main>;
}
