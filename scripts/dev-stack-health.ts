// Verifies a running dev stack end to end (after `pnpm dev:up`). Used by CI and
// handy locally: it checks real behaviour, not just that containers exist.
import { spawnSync } from "node:child_process";

function compose(...args: string[]): string {
  const run = spawnSync("docker", ["compose", ...args], { encoding: "utf8" });
  if (run.status !== 0) throw new Error(`docker compose ${args.join(" ")}: ${run.stderr}`);
  return run.stdout;
}

// Variable keys keep Biome (useLiteralKeys) and tsc (noPropertyAccessFromIndexSignature) both happy.
const fromEnv = (key: string, fallback: string): string => process.env[key] ?? fallback;
const meili = `http://127.0.0.1:${fromEnv("MEILI_PORT", "7700")}`;
const minio = `http://127.0.0.1:${fromEnv("MINIO_PORT", "9000")}`;
const user = fromEnv("POSTGRES_USER", "kingside");
const bucket = fromEnv("MINIO_BUCKET", "kingside-dev");

const failures: string[] = [];
async function check(name: string, fn: () => Promise<string> | string): Promise<void> {
  try {
    console.log(`ok   ${name}: ${await fn()}`);
  } catch (error) {
    failures.push(name);
    console.error(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

await check("postgres", () => {
  const out = compose(
    "exec",
    "-T",
    "postgres",
    "psql",
    "-U",
    user,
    "-d",
    "kingside_test",
    "-tAc",
    "select extname from pg_extension where extname = 'pg_trgm'",
  ).trim();
  if (out !== "pg_trgm")
    throw new Error("pg_trgm missing in kingside_test (init script did not run)");
  return "kingside_test exists and has pg_trgm";
});

await check("meilisearch", async () => {
  const res = await fetch(`${meili}/health`);
  const body = (await res.json()) as { status?: string };
  if (body.status !== "available") throw new Error(`status ${body.status}`);
  return "available";
});

await check("minio", async () => {
  const res = await fetch(`${minio}/minio/health/live`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return "live";
});

await check("minio bucket", () => {
  const out = compose("ps", "--all", "--format", "json", "minio-init");
  const state = JSON.parse(out.trim().split("\n")[0] ?? "{}") as {
    State?: string;
    ExitCode?: number;
  };
  if (state.State !== "exited" || state.ExitCode !== 0) {
    throw new Error(`bootstrap job state ${state.State} exit ${state.ExitCode}`);
  }
  const ls = compose(
    "run",
    "--rm",
    "--no-deps",
    "--entrypoint",
    "/bin/sh",
    "minio-init",
    "-c",
    `mc alias set local http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null && mc ls local`,
  );
  if (!ls.includes(`${bucket}/`)) throw new Error(`bucket ${bucket} not found in: ${ls}`);
  return `${bucket} exists`;
});

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed: ${failures.join(", ")}`);
  process.exit(1);
}
console.log("\nDev stack healthy.");
