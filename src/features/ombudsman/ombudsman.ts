import { api } from "../../services/http";

export type TicketType = "complaint" | "compliment" | "suggestion_other";
export type TicketStatus = "open" | "read" | "contact_attempt" | "contact_failed" | "resolved";
export interface Ticket {
  id: number; sectorId: number; sectorName?: string; ticketType: TicketType; status: TicketStatus; body: string;
  phone: string | null; occurredAt: string; createdAt: string; updatedAt: string;
  acceptedPolicyVersionId?: number; policyAcceptedAt?: string;
}
export interface TicketPage { items: Ticket[]; page: number; pageSize: number; total: number }
export interface TicketFilters { sectorId?: number; ticketType?: TicketType; status?: TicketStatus; view?: "recent" | "all" | "open" | "in_progress" | "resolved"; from?: string; to?: string; page?: number; pageSize?: number }
export interface TicketComment { id: number; ticketId: number; body: string; createdAt: string; authorId: number; authorName: string }
export interface NotificationState { unseenCount: number; toastsEnabled: boolean }
export interface NotificationEvent { type: "ombudsman.recovery" | "ombudsman.new" | "ombudsman.updated"; count: number; unseenCount?: number; grouped: boolean; recovery: boolean; toastsEnabled: boolean }
export const MAX_PUBLIC_MESSAGE_LENGTH = 300;
export function formatPhone(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 2) return digits ? `(${digits}` : "";
  if (digits.length <= 7) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}
export function phonePayload(value: string): string | undefined {
  const digits = value.replace(/\D/g, "");
  return digits || undefined;
}
export const ombudsmanService = {
  notifications() { return api.request<NotificationState>("/api/ombudsman/notifications"); },
  markSeen() { return api.request<NotificationState>("/api/ombudsman/notifications/seen", { method: "POST" }); },
  setToastsEnabled(toastsEnabled: boolean) { return api.request<NotificationState>("/api/ombudsman/notifications/preferences", { method: "PUT", body: { toastsEnabled } }); },
  create(input: { sectorId: number; ticketType: TicketType; body: string; phone?: string; policyAccepted: true }) {
    return api.request<{ id: number; status: TicketStatus }>("/api/public/ombudsman/tickets", { method: "POST", body: input, csrf: false, refreshOnUnauthorized: false });
  },
  list(filters: TicketFilters) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) if (value !== undefined) query.set(key, String(value));
    return api.request<TicketPage>(`/api/ombudsman/tickets?${query}`);
  },
  get(id: number) { return api.request<Ticket>(`/api/ombudsman/tickets/${id}`); },
  comments(id: number) { return api.request<{items: TicketComment[]; page:number; pageSize:number; total:number}>(`/api/ombudsman/tickets/${id}/comments`); },
  addComment(id: number, body: string) { return api.request<TicketComment>(`/api/ombudsman/tickets/${id}/comments`, {method:"POST",body:{body}}); },
  updateStatus(id: number, status: TicketStatus) { return api.request<{ id: number; status: TicketStatus }>(`/api/ombudsman/tickets/${id}/status`, { method: "PATCH", body: { status } }); },
};
