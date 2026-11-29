# 0022 · Talking to a process over a text protocol: UCI, streaming and cancellation

## The idea

A chess engine is a separate program. You do not call it, you talk to it: write a line of text, read lines back. UCI (Universal Chess Interface) is that conversation. Almost every "integrate a tool that runs elsewhere" problem (language servers, database drivers, a Redis client, an LSP, a browser extension talking to a native host) has the same shape, so it is worth learning once.

### UCI is a state machine, not a function

```text
            uci                    isready              position + go
 start ───────────▶ handshaking ────────────▶ idle ──────────────────▶ searching
                      ▲   uciok                ▲  readyok                │  │ stop
                      │                        │                bestmove │  ▼
                      │                        └─────────────────────────┘ stopping
                      │                                            bestmove │
                      └──────────────────────────────────────────────────────┘ (back to idle)
```

The same bytes mean different things in different states. `bestmove` only makes sense after a `go`. `setoption` is only legal when idle. A client that ignores the state will, sooner or later, read a `bestmove` that belongs to the previous search. Kingside's `UciEngine` makes the state explicit: one active job at a time, and the next job is not started until the previous one has produced its `bestmove`.

### Request/response versus a stream of events

`isready` is request/response: exactly one `readyok` comes back. `go` is different: it produces a *stream* (`info depth 1 ...`, `info depth 2 ...`) and then one terminal event (`bestmove`). The right client shape for that is an async iterable of events plus a promise for the final answer, which is what `Analysis` is: `for await (const info of analysis)` and `await analysis.result`.

Two details that bite:

- **Register the listener before you send.** A fast (or synchronous, in a test) transport can answer before the next line of code runs. `UciEngine.#exchange` adds the waiter first, then sends.
- **The fence.** `isready` is a barrier: the engine answers it only after it has processed every command before it. Sending `position ...`, then `isready`, and waiting for `readyok` before `go` guarantees that anything stale (a `bestmove` from a cancelled search) was printed *before* the `readyok` and can be recognised and dropped.

### Backpressure

The engine prints at its own pace and never waits for you. If the UI is slow, something has to give. Options: block the producer (impossible, it is another process), buffer without bound (memory leak), or drop. For `info` lines dropping is correct, because each line is superseded by a deeper one. `Analysis` buffers at most 256 unread infos and drops the oldest; `result` is computed from the engine's output, not from what the consumer read, so it is never affected.

### Cancellation: `stop` is a request, not a kill

`stop` asks the engine to wrap up. It still prints its best-so-far `bestmove`, and only then is it idle again. So cancelling is two-phase: send `stop`, keep the job registered until `bestmove`, and only then resolve. Add a timeout, because a wedged engine will never answer, and an `AbortSignal` so callers can use the standard web cancellation primitive. Cancelling something that has not started yet must not send anything at all.

### Why the engine runs off the main thread

A search keeps a core at 100% for seconds. JavaScript runs UI and logic on one thread, so an in-thread engine would freeze scrolling and clicks. The fix is a second thread of execution that cannot touch your objects: a Web Worker in the browser, a child process (a Tauri sidecar) on desktop, a native plugin thread on mobile. These communicate by **message passing**: you copy a message in, you get messages out. There is no shared state to lock, at the price of serialisation and no way to "just call a function". Shared memory (a `SharedArrayBuffer`, needed for multi-threaded WASM) is the exception, and browsers only allow it on cross-origin isolated pages (note 0010).

### One interface, three transports

The lowest common denominator across the three platforms is "send a line, receive lines". So that is the only thing an adapter must implement (`Transport`): `send`, `onLine`, `onClose`, `close`. Everything else (handshake, option validation, the state machine, cancellation, result aggregation) is written once in `UciEngine`. This is the ports-and-adapters pattern: the core depends on a small interface that it owns, and the platform-specific code is a thin plug. Stdio is a byte stream, not a line stream, so a `LineSplitter` is provided for adapters that read chunks.

## Where Kingside uses it

- `packages/engine/src/uci.ts`: command builders (rejecting line breaks, so an option value cannot smuggle in a second command) and a total line parser (unknown tokens are skipped, `info string` swallows the rest of the line, `lowerbound`/`upperbound` become a `bound`).
- `packages/engine/src/uci-engine.ts`: the state machine, the fence before every `go`, two-phase cancel, timeouts and crash handling.
- `packages/engine/src/testing/`: `ScriptedTransport` (answer lines from a script, synchronously) and `FakeEngine` (a deterministic Stockfish look-alike) plus `runEngineContract`, which every real adapter (#82 worker, #118 native) must also pass.

## Try it

1. `pnpm --filter @kingside/engine test` and read `src/uci-engine.test.ts`, "does not leak a stale bestmove into the next job".
2. In `uci-engine.ts`, move the `this.#transport.send(position)` fence after the `go` and watch which tests fail.
3. Make `FakeEngine({ mode: "manual" })` step by hand and print `transport.received` after a cancel.
4. Pipe a real engine through the parser: `printf 'uci\nisready\nposition startpos\ngo depth 8\n' | stockfish | head -50`, then feed lines to `parseLine`.

## Further reading

- The UCI specification (`uci-interface.txt`, shipped with the Stockfish docs and mirrored by the Chess Programming Wiki).
- Language Server Protocol overview: the same transport-agnostic design for editors.
- MDN: Using Web Workers; Tauri docs: Embedding external binaries (sidecars).
