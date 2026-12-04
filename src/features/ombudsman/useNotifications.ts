import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ombudsmanService, type NotificationEvent, type NotificationState } from "./ombudsman";

export function useNotifications(userId: number | undefined, enabled: boolean, currentPath: string) {
  const client = useQueryClient();
  const key = ["ombudsman-notifications", userId];
  const state = useQuery({ queryKey: key, queryFn: ombudsmanService.notifications, enabled, retry: false });
  const [toast, setToast] = useState("");
  const initial = useRef(true);
  const previous = useRef(0);
  const pathRef = useRef(currentPath);
  pathRef.current = currentPath;
  if (initial.current && state.data && previous.current === 0) previous.current = state.data.unseenCount;
  useEffect(() => {
    if (!enabled) return;
    if (typeof EventSource === "undefined") return;
    const base = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");
    const source = new EventSource(`${base}/api/ombudsman/notifications/events`, { withCredentials: true });
    source.addEventListener("notification", raw => {
      try {
        const event = JSON.parse((raw as MessageEvent).data) as NotificationEvent;
        const unseenCount = event.recovery ? event.count : event.unseenCount;
        if (typeof unseenCount !== "number") return;
        const before = previous.current;
        previous.current = unseenCount;
        client.setQueryData<NotificationState>(key, { unseenCount, toastsEnabled: event.toastsEnabled });
        if (event.type === "ombudsman.updated") window.dispatchEvent(new Event("fhdod:ombudsman-updated"));
        if (event.type === "ombudsman.new") window.dispatchEvent(new Event("fhdod:ombudsman-updated"));
        const increase = event.recovery ? Math.max(0, unseenCount - before) : event.type === "ombudsman.new" ? event.count : 0;
        if (!initial.current && increase > 0 && event.toastsEnabled && pathRef.current !== "/ouvidoria")
          setToast(`+${increase} ${increase === 1 ? "novo chamado" : "novos chamados"} na ouvidoria`);
        initial.current = false;
      } catch { void client.invalidateQueries({ queryKey: key }); }
    });
    source.addEventListener("refresh-error", () => void client.invalidateQueries({ queryKey: key }));
    source.onerror = () => { /* EventSource reconnects; recovery event reconciles the counter. */ };
    return () => source.close();
  }, [enabled, userId, client]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (!enabled || currentPath !== "/ouvidoria") return;
    let active = true;
    void ombudsmanService.markSeen().then(value => {
      if (active) { previous.current = value.unseenCount; client.setQueryData(key, value); setToast(""); }
    }).catch(() => void client.invalidateQueries({ queryKey: key }));
    return () => { active = false; };
  }, [enabled, currentPath, client, userId]);
  return { state, toast };
}
