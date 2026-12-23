import { useEffect, useState } from "react";
import type { AuthenticatedUser } from "../auth/auth.types";
import { ChangeEmailForm, PasswordForm } from "../auth/AuthForms";
import { sectorsService, type Sector } from "../sectors/sectors";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ombudsmanService } from "../ombudsman/ombudsman";
import { Alert } from "../../components/ui/Feedback";

export function AccountPage({ user, onCredentialChange }: { user: AuthenticatedUser; onCredentialChange: () => void }) {
  const [sectors, setSectors] = useState<Sector[] | null>(null);
  const [sectorError, setSectorError] = useState(false);
  useEffect(() => {
    if (user.role !== "sector_manager") return;
    let active = true;
    sectorsService.list().then((result) => { if (active) setSectors(result.filter((sector) => !sector.deletedAt)); }).catch(() => { if (active) setSectorError(true); });
    return () => { active = false; };
  }, [user.role]);
  return <section>
    <div className="fhdod-page-heading"><div><p className="eyebrow">Minha conta</p><h1>Dados de acesso</h1><p>Confira seu perfil e atualize suas credenciais institucionais.</p></div></div>
    <div className="fhdod-account-layout">
      <section className="fhdod-profile-card fhdod-account-summary" aria-label="Perfil"><h2>Perfil</h2><dl><div><dt>Nome completo</dt><dd>{user.name}</dd></div><div><dt>E-mail</dt><dd>{user.email}</dd></div><div><dt>Perfil</dt><dd>{user.role === "superuser" ? "Administrador" : "Gestor de setor"}</dd></div></dl></section>
      {user.role === "superuser" && <OmbudsmanNotificationPreference />}
      {user.role === "sector_manager" && <section className="fhdod-profile-card fhdod-account-summary" aria-label="Setores vinculados"><h2>Setores vinculados</h2>{sectorError ? <p>Não foi possível carregar os setores.</p> : sectors === null ? <p>Carregando setores…</p> : sectors.length ? <ul>{sectors.map((sector) => <li key={sector.id}>{sector.name}</li>)}</ul> : <p>Nenhum setor vinculado.</p>}</section>}
      <ChangeEmailForm onSuccess={onCredentialChange} />
      <PasswordForm embedded onSuccess={onCredentialChange} />
    </div>
  </section>;
}

function OmbudsmanNotificationPreference() {
  const client = useQueryClient();
  const notification = useQuery({ queryKey: ["ombudsman-preferences"], queryFn: ombudsmanService.notifications, retry: false });
  const [savingPreference,setSavingPreference]=useState(false);
  const [preferenceError,setPreferenceError]=useState("");
  return <>    <section className="fhdod-profile-card fhdod-account-summary" aria-label="Notificações"><h2>Notificações</h2><p>Escolha se novos chamados da Ouvidoria devem aparecer na tela.</p>{preferenceError&&<Alert tone="danger">{preferenceError}</Alert>}{notification.data?<label className="ombudsman-notification-toggle"><span>Notificações da Ouvidoria</span><input type="checkbox" role="switch" checked={notification.data.toastsEnabled} disabled={savingPreference} onChange={event=>{const enabled=event.target.checked;setSavingPreference(true);setPreferenceError("");void ombudsmanService.setToastsEnabled(enabled).then(value=>{client.setQueryData(["ombudsman-preferences"],value);client.setQueriesData({queryKey:["ombudsman-notifications"]},value);}).catch(()=>setPreferenceError("Não foi possível salvar a preferência. Tente novamente.")).finally(()=>setSavingPreference(false));}} /></label>:<p>{notification.isError?"Não foi possível carregar a preferência.":"Carregando preferência…"}</p>}</section></>;
}
