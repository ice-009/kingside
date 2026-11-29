import { FakeEngine, runEngineContract } from "./testing/index.ts";

runEngineContract("FakeEngine (auto)", () => new FakeEngine({ stepDelayMs: 0 }));
runEngineContract("FakeEngine (slow steps)", () => new FakeEngine({ stepDelayMs: 2 }));
