import { UciEngine } from "@kingside/engine";
import { describe, expect, it } from "vitest";
import { PlatformError } from "../ports.ts";
import type { PlatformHarness } from "./harness.ts";

/**
 * The behaviour every adapter must have. Call it from each adapter's test file with a factory
 * that returns a fresh harness. It is the executable form of the port documentation: if the web
 * adapter passes and the desktop adapter passes, the app cannot tell them apart except through
 * `capabilities`, and the capability flags are checked against what the ports actually do.
 */
export function runPlatformContract(
  name: string,
  setup: () => PlatformHarness | Promise<PlatformHarness>,
): void {
  describe(`Platform contract: ${name}`, () => {
    it("storage round-trips JSON values as copies and lists keys sorted", async () => {
      const { platform } = await setup();
      const { storage } = platform;
      expect(await storage.get("missing")).toBeUndefined();
      const value = { theme: "dark", sizes: [1, 2.5], nested: { on: true, none: null } };
      await storage.set("b", value);
      await storage.set("a", "text");
      await storage.set("c", 0);
      expect(await storage.get("b")).toEqual(value);
      const copy = (await storage.get("b")) as { theme: string };
      copy.theme = "changed";
      expect(await storage.get("b")).toEqual(value);
      expect(await storage.keys()).toEqual(["a", "b", "c"]);
      await storage.set("a", false);
      expect(await storage.get("a")).toBe(false);
      await storage.delete("a");
      await storage.delete("never-set");
      expect(await storage.get("a")).toBeUndefined();
      expect(await storage.keys()).toEqual(["b", "c"]);
    });

    it("engine availability matches the capability, and the engine speaks UCI", async () => {
      const { platform } = await setup();
      expect(platform.engine.available).toBe(platform.capabilities.hasEngine);
      if (!platform.capabilities.hasEngine) {
        await expect(platform.engine.connect()).rejects.toMatchObject({ code: "unsupported" });
        return;
      }
      const engine = new UciEngine(await platform.engine.connect());
      const caps = await engine.init();
      expect(caps.name.length).toBeGreaterThan(0);
      await engine.quit();
    });

    it("opens the picked file, and resolves null when the user cancels", async () => {
      const h = await setup();
      h.queuePick({ name: "game.pgn", text: "1. e4 *" });
      expect(await h.platform.files.openText({ extensions: [".pgn"] })).toEqual({
        name: "game.pgn",
        text: "1. e4 *",
      });
      h.queuePick(null);
      expect(await h.platform.files.openText({ extensions: [".pgn"] })).toBeNull();
    });

    it("saves a file, and reports a cancelled save as false", async () => {
      const h = await setup();
      const file = { name: "export.pgn", text: "1. d4 *", mimeType: "application/x-chess-pgn" };
      expect(await h.platform.files.saveText(file)).toBe(true);
      expect(h.saved()).toEqual([{ name: "export.pgn", text: "1. d4 *" }]);
      h.queueSaveAnswer(false);
      if (h.platform.capabilities.hasFileSystem) {
        expect(await h.platform.files.saveText(file)).toBe(false);
        expect(h.saved()).toHaveLength(1);
      }
    });

    it("notifies only after permission is granted, and never prompts by itself", async () => {
      const h = await setup();
      const { notifier, capabilities } = h.platform;
      expect(await notifier.notify({ title: "Review ready" })).toBe(false);
      expect(h.shown()).toEqual([]);
      if (!capabilities.canNotify) {
        expect(await notifier.requestPermission()).toBe("denied");
        return;
      }
      expect(await notifier.permission()).toBe("prompt");
      h.queuePermissionAnswer("granted");
      expect(await notifier.requestPermission()).toBe("granted");
      expect(await notifier.permission()).toBe("granted");
      expect(await notifier.notify({ title: "Review ready", body: "3 blunders" })).toBe(true);
      expect(h.shown()).toEqual([{ title: "Review ready", body: "3 blunders" }]);
    });

    it("shares when it can, reports cancellation, and says unsupported otherwise", async () => {
      const h = await setup();
      const data = { title: "Game", url: "https://kingside.example/g/1" };
      if (!h.platform.capabilities.canShare) {
        expect(await h.platform.share.share(data)).toBe("unsupported");
        return;
      }
      expect(await h.platform.share.share(data)).toBe("shared");
      h.queueShareAnswer("cancelled");
      expect(await h.platform.share.share(data)).toBe("cancelled");
      expect(h.shared()).toEqual([data]);
    });

    it("delivers deep links to subscribers until they unsubscribe", async () => {
      const h = await setup();
      const seen: string[] = [];
      const unsubscribe = h.platform.deepLinks.subscribe((url) => seen.push(url));
      if (h.openLink === undefined) {
        unsubscribe();
        expect(seen).toEqual([]);
        return;
      }
      h.openLink("kingside://game/42");
      unsubscribe();
      h.openLink("kingside://game/43");
      await Promise.resolve();
      expect(seen).toEqual(["kingside://game/42"]);
    });

    it("vibrates only where it can, and never throws", async () => {
      const h = await setup();
      await h.platform.haptics.impact("light");
      expect(h.vibrations()).toEqual(h.platform.capabilities.canVibrate ? ["light"] : []);
    });

    it("self-updates only where it can", async () => {
      const h = await setup();
      const { updater, capabilities } = h.platform;
      expect(await updater.check()).toBeNull();
      if (!capabilities.canInstallUpdate) {
        expect(h.offerUpdate).toBeUndefined();
        await expect(updater.install()).rejects.toBeInstanceOf(PlatformError);
        return;
      }
      h.offerUpdate?.({ version: "1.2.0", notes: "Faster review" });
      expect(await updater.check()).toEqual({ version: "1.2.0", notes: "Faster review" });
      await updater.install();
      expect(h.installs()).toBe(1);
    });
  });
}
