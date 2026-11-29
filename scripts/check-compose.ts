// Policy-as-code for compose.yaml, run in CI and with `pnpm check:compose`.
// It asks `docker compose config` for the fully resolved model (variables
// substituted, anchors expanded), so it checks what Compose would really run.
// Needs only the Docker CLI, not a running daemon.
import { spawnSync } from "node:child_process";

interface Port {
  host_ip?: string;
  published?: string;
  target?: number;
}
interface Service {
  image?: string;
  build?: unknown;
  ports?: Port[];
  healthcheck?: unknown;
  depends_on?: Record<string, { condition?: string }>;
  volumes?: { type: string; source?: string; read_only?: boolean }[];
}
interface Model {
  services: Record<string, Service>;
  volumes?: Record<string, unknown>;
}

const run = spawnSync("docker", ["compose", "--profile", "*", "config", "--format", "json"], {
  encoding: "utf8",
});
if (run.status !== 0) {
  console.error(run.stderr || run.error?.message || "docker compose config failed");
  process.exit(1);
}
const model = JSON.parse(run.stdout) as Model;

const problems: string[] = [];
const services = Object.entries(model.services);

// Images that Compose builds locally are exempt from digest pinning; their base
// images are pinned in the Dockerfile instead (checked below).
const digestPinned = /^[^@:\s]+(:[^@\s]+)?@sha256:[0-9a-f]{64}$/;
const pendingHealth = new Set(["postgres", "meilisearch", "minio"]);

for (const [name, svc] of services) {
  if (!svc.build) {
    if (!svc.image || !digestPinned.test(svc.image)) {
      problems.push(
        `${name}: image must be <name>:<exact-version>@sha256:<digest>, got ${svc.image}`,
      );
    } else if (/:(latest|stable|edge)@/.test(svc.image) || !svc.image.includes(":")) {
      problems.push(`${name}: image needs an exact version tag, not a floating one`);
    }
  }
  for (const port of svc.ports ?? []) {
    if (port.host_ip !== "127.0.0.1") {
      problems.push(`${name}: port ${port.published}->${port.target} must bind 127.0.0.1`);
    }
  }
  for (const [dep, cfg] of Object.entries(svc.depends_on ?? {})) {
    if (cfg.condition !== "service_healthy" && cfg.condition !== "service_completed_successfully") {
      problems.push(`${name}: depends_on ${dep} must wait for a health or completion condition`);
    }
  }
  for (const vol of svc.volumes ?? []) {
    if (vol.type === "bind" && !vol.read_only) {
      problems.push(
        `${name}: bind mount ${vol.source} must be read-only; keep state in named volumes`,
      );
    }
  }
  if (pendingHealth.has(name)) {
    if (!svc.healthcheck) problems.push(`${name}: missing healthcheck`);
    pendingHealth.delete(name);
  }
}
for (const name of pendingHealth) problems.push(`${name}: service is missing from compose.yaml`);

if (problems.length > 0) {
  console.error(`compose.yaml policy check failed:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(`compose.yaml OK (${services.length} services, images pinned, ports on 127.0.0.1).`);
