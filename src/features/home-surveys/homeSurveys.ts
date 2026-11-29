import { api } from "../../services/http";
export interface HomeQuestion { id: number; sectorId: number; sectorName: string; formVersionId: number; questionId: number; questionVersionId: number; text: string; position: number; isNps: boolean; questionKind: "sector" | "standard" }
export interface HomeCampaign { id: string; name: string; sectorIds: number[]; createdAt: string }
export interface HomeCampaignDetail extends HomeCampaign { questions: HomeQuestion[] }
export interface HomeInvite { id: string; campaignId: string; token: string; status: "generated" | "sent" | "responded" | "expired" | "revoked"; createdAt: string; sentAt: string | null; expiresAt: string | null; respondedAt: string | null; revokedAt: string | null }
export interface HomeStats { campaignId: string; sectorId: number | null; counts: { generated: number; sent: number; awaiting: number; responded: number; expired: number; revoked: number; responseRate: number | null }; bySector: { sectorId: number; sectorName: string; responses: number; satisfactionMean: number | null; npsMean: number | null; npsIndex: number | null }[]; distribution: { questionId: number; sectorId: number; text: string; isNps: boolean; score: number; responses: number }[]; evolution: { day: string; responses: number }[] }
export interface HomePublicForm { campaignName: string; expiresAt: string; questions: HomeQuestion[] }
export interface HomeAnswer { questionId: number; status: "answered" | "skipped"; score: number | null }
const path = "/api/home-surveys";
export const homeSurveysService = {
  campaigns: () => api.request<HomeCampaign[]>(`${path}/campaigns`),
  campaign: (id: string) => api.request<HomeCampaignDetail>(`${path}/campaigns/${encodeURIComponent(id)}`),
  createCampaign: (input: { name: string; sectorIds: number[]; questions: { sectorId: number; questionId: number; questionVersionId: number }[] }) => api.request<HomeCampaign>(`${path}/campaigns`, { method: "POST", body: input }),
  invites: (id: string) => api.request<HomeInvite[]>(`${path}/campaigns/${encodeURIComponent(id)}/invites`),
  createInvites: (id: string, count: number) => api.request<HomeInvite[]>(`${path}/campaigns/${encodeURIComponent(id)}/invites`, { method: "POST", body: { count } }),
  markSent: (id: string) => api.request<HomeInvite>(`${path}/invites/${encodeURIComponent(id)}/send`, { method: "POST", body: {} }),
  revoke: (id: string) => api.request<HomeInvite>(`${path}/invites/${encodeURIComponent(id)}/revoke`, { method: "POST", body: {} }),
  statistics: (id: string, sectorId?: number) => api.request<HomeStats>(`${path}/campaigns/${encodeURIComponent(id)}/statistics${sectorId ? `?sectorId=${sectorId}` : ""}`),
  currentForm: (sectorId: number) => api.request<{ sectorId: number; sectorName: string; formVersionId: number; questions: { questionId: number; questionVersionId: number; text: string; position: number; isNps: boolean; questionKind: "sector" | "standard" }[] }>(`/api/public/sectors/${sectorId}/current-form`),
  publicForm: (token: string) => api.request<HomePublicForm>(`/api/public/home-surveys/${encodeURIComponent(token)}`, { credentials: "omit", refreshOnUnauthorized: false }),
  submit: (token: string, answers: HomeAnswer[]) => api.request<{ status: "responded"; completedAt: string }>(`/api/public/home-surveys/${encodeURIComponent(token)}/responses`, { method: "POST", body: { answers }, credentials: "omit", csrf: false, refreshOnUnauthorized: false }),
};
export const homeInviteLink = (token: string) => `${window.location.origin}/avaliacao-domiciliar/${encodeURIComponent(token)}`;
