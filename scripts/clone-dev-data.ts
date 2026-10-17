import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

function readEnvFile(path: string) {
  const values: Record<string, string> = {};
  try {
    for (const rawLine of readFileSync(path, "utf8").split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const separator = line.indexOf("=");
      if (separator < 1) continue;
      const key = line.slice(0, separator).trim();
      const value = line.slice(separator + 1).trim().replace(/^(["'])(.*)\1$/, "$2");
      values[key] = value;
    }
  } catch {
    // Explicit process environment variables can be used without an .env file.
  }
  return values;
}

function run(command: string, args: string[]) {
  const result = spawnSync(command, args, { stdio: "inherit", env: process.env });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed with exit code ${result.status ?? "unknown"}.`);
}

function databaseToolUrl(value: string) {
  const url = new URL(value);
  url.searchParams.delete("schema");
  return url.toString();
}

const fileEnv = readEnvFile(".env");
const source = process.env.SOURCE_DATABASE_URL || fileEnv.SOURCE_DATABASE_URL || fileEnv.DATABASE_URL;
const isStagingClone = process.argv.includes("--staging");

if (!source) throw new Error("Set SOURCE_DATABASE_URL (or DATABASE_URL in .env) to the read-only source database.");
const sourceUrl = new URL(source);
const defaultStagingUrl = new URL(source);
defaultStagingUrl.pathname = "/chills_erp_staging";
const target = isStagingClone
  ? process.env.STAGING_DATABASE_URL || fileEnv.STAGING_DATABASE_URL || defaultStagingUrl.toString()
  : process.env.DEV_DATABASE_URL || "postgresql://postgres:postgres@127.0.0.1:5433/chills_erp_dev?schema=public";
if (source === target) throw new Error("Source and development database URLs must be different.");

const targetUrl = new URL(target);
const targetDatabase = targetUrl.pathname.replace(/^\//, "");
const isLocalTarget = ["127.0.0.1", "localhost", "::1"].includes(targetUrl.hostname);
if (isStagingClone) {
  if (isLocalTarget || targetUrl.hostname !== sourceUrl.hostname || !targetDatabase.toLowerCase().includes("staging")) {
    throw new Error("Safety check failed: the staging target must use the source host and a database name containing 'staging'.");
  }
} else if (!isLocalTarget || !targetDatabase.toLowerCase().includes("dev")) {
  throw new Error("Safety check failed: DEV_DATABASE_URL must be local and its database name must contain 'dev'.");
}

const adminUrl = new URL(isStagingClone ? source : target);
if (!isStagingClone) adminUrl.pathname = "/postgres";
adminUrl.searchParams.delete("schema");
const tempDirectory = mkdtempSync(join(tmpdir(), "chills-erp-clone-"));
const dumpPath = join(tempDirectory, "source.sql");
const sourceToolUrl = databaseToolUrl(source);
const targetToolUrl = databaseToolUrl(target);
const pgToolsImage = process.env.PG_TOOLS_IMAGE || fileEnv.PG_TOOLS_IMAGE || "postgres:18-alpine";
const containerTargetUrl = new URL(targetToolUrl);
if (isLocalTarget) containerTargetUrl.hostname = "host.docker.internal";

try {
  console.log(`Preparing isolated ${isStagingClone ? "staging" : "development"} database ${targetDatabase}...`);
  const existenceCheck = spawnSync(
    "psql",
    [adminUrl.toString(), "-At", "-c", `SELECT 1 FROM pg_database WHERE datname = '${targetDatabase.replace(/'/g, "''")}'`],
    { encoding: "utf8", env: process.env }
  );
  if (existenceCheck.error) throw existenceCheck.error;
  if (existenceCheck.status !== 0) throw new Error("Could not inspect the local PostgreSQL server.");
  if (existenceCheck.stdout.trim() !== "1") {
    run("createdb", ["--maintenance-db", adminUrl.toString(), targetDatabase]);
  }
  run("psql", [targetToolUrl, "-v", "ON_ERROR_STOP=1", "-c", "DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;"]);

  console.log("Reading the source database (no source writes are performed)...");
  run("docker", [
    "run",
    "--rm",
    "--volume",
    `${tempDirectory}:/work`,
    pgToolsImage,
    "pg_dump",
    sourceToolUrl,
    "--format=plain",
    "--no-owner",
    "--no-acl",
    "--file",
    "/work/source.sql"
  ]);

  const compatibleDump = readFileSync(dumpPath, "utf8")
    .replace(/^SET transaction_timeout = .*;\r?\n/gm, "");
  writeFileSync(dumpPath, compatibleDump);

  console.log(`Restoring the isolated ${isStagingClone ? "staging" : "development"} copy...`);
  run("docker", [
    "run",
    "--rm",
    "--volume",
    `${tempDirectory}:/work`,
    pgToolsImage,
    "psql",
    containerTargetUrl.toString(),
    "-v",
    "ON_ERROR_STOP=1",
    "--file",
    "/work/source.sql"
  ]);
  console.log(`${isStagingClone ? "Staging" : "Development"} copy ready: ${targetUrl.hostname}:${targetUrl.port}/${targetDatabase}`);
} finally {
  rmSync(tempDirectory, { recursive: true, force: true });
}
