// Shared fakes for the adapter tests: a store of user decisions, and a hub of fake UCI engines
// that talks the way a native bridge does (ids on every message, a banner line before the id).
import { FakeUciTransport } from "@kingside/engine/testing";
import type { ImpactStrength, Permission, ShareData, TextFile, UpdateInfo } from "./ports.ts";

export function userScript() {
  return {
    picks: [] as (TextFile | null)[],
    saveAnswers: [] as boolean[],
    saved: [] as TextFile[],
    permission: "prompt" as Permission,
    permissionAnswers: [] as Permission[],
    shown: [] as { title: string; body?: string }[],
    shareAnswers: [] as ("shared" | "cancelled")[],
    shared: [] as ShareData[],
    vibrations: [] as ImpactStrength[],
    offered: null as UpdateInfo | null,
    installs: 0,
  };
}

export type UserScript = ReturnType<typeof userScript>;

/** Fake native engines. `start` emits a banner line before it returns the id, like Stockfish. */
export function engineHub() {
  const engines = new Map<number, FakeUciTransport>();
  const lineListeners = new Set<(id: number, line: string) => void>();
  const exitListeners = new Set<(id: number, error?: string) => void>();
  let next = 1;
  return {
    engines,
    onLine(h: (id: number, line: string) => void) {
      lineListeners.add(h);
      return () => void lineListeners.delete(h);
    },
    onExit(h: (id: number, error?: string) => void) {
      exitListeners.add(h);
      return () => void exitListeners.delete(h);
    },
    start(): number {
      const id = next++;
      const engine = new FakeUciTransport();
      engines.set(id, engine);
      engine.onLine((line) => {
        for (const h of [...lineListeners]) h(id, line);
      });
      for (const h of [...lineListeners]) h(id, "Stockfish 17 by the Stockfish developers");
      return id;
    },
    send(id: number, line: string) {
      engines.get(id)?.send(line);
    },
    stop(id: number) {
      void engines.get(id)?.close();
    },
    crash(id: number, error: string) {
      for (const h of [...exitListeners]) h(id, error);
    },
  };
}
