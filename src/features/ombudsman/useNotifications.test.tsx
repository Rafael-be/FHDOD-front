import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { useNotifications } from "./useNotifications";
import { ombudsmanService } from "./ombudsman";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("mantém o contador, agrupa toasts e reconcilia a recuperação sem reconectar ao navegar", async () => {
  const listeners = new Map<string, (event: MessageEvent) => void>();
  const close = vi.fn();
  const sources: string[] = [];
  class FakeEventSource {
    constructor(url: string) { sources.push(url); }
    addEventListener(type: string, listener: EventListener) { listeners.set(type, listener as (event: MessageEvent) => void); }
    close = close;
  }
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.spyOn(ombudsmanService, "notifications").mockResolvedValue({ unseenCount: 0, toastsEnabled: true });
  vi.spyOn(ombudsmanService, "markSeen").mockResolvedValue({ unseenCount: 0, toastsEnabled: true });
  const host = document.createElement("div"), root = createRoot(host), client = new QueryClient();
  function Harness({ path }: { path: string }) {
    const { state, toast } = useNotifications(7, true, path);
    return <div><span>{state.data?.unseenCount}</span><p>{toast}</p></div>;
  }
  const render = async (path: string) => act(async () => root.render(<QueryClientProvider client={client}><Harness path={path} /></QueryClientProvider>));
  const emit = async (event: object) => act(async () => listeners.get("notification")?.({ data: JSON.stringify(event) } as MessageEvent));
  await render("/");
  await emit({ type: "ombudsman.recovery", count: 0, grouped: false, recovery: true, toastsEnabled: true });
  await emit({ type: "ombudsman.new", count: 5, unseenCount: 5, grouped: true, recovery: false, toastsEnabled: true });
  expect(host.textContent).toContain("5+5 novos chamados na ouvidoria");
  await emit({ type: "ombudsman.updated", count: 1, unseenCount: 5, grouped: false, recovery: false, toastsEnabled: true });
  expect(host.textContent).toContain("+5 novos chamados");
  await emit({ type: "ombudsman.recovery", count: 8, grouped: false, recovery: true, toastsEnabled: true });
  expect(host.textContent).toContain("8+3 novos chamados na ouvidoria");
  await render("/ouvidoria");
  expect(sources).toHaveLength(1);
  expect(host.textContent).toContain("0");
  await emit({ type: "ombudsman.new", count: 2, unseenCount: 2, grouped: true, recovery: false, toastsEnabled: false });
  expect(host.textContent).not.toContain("+2 novos chamados");
  await act(async () => root.unmount());
  expect(close).toHaveBeenCalledTimes(1);
  client.clear();
});
