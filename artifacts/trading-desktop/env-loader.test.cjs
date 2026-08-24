"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const {
  loadFirstEnvironmentFile,
  parseEnvironmentFile,
  portableEnvironmentCandidates,
} = require("./env-loader.cjs");

test("parser supports credentials containing URL separators without interpreting them", () => {
  const parsed = parseEnvironmentFile([
    "# NexusAI test configuration",
    "DATABASE_URL=postgresql://user:p@ss=word@db.example/postgres?sslmode=verify-full",
    "BYBIT_ENV='testnet'",
    'BYBIT_API_SECRET="abc\\\\def"',
  ].join("\n"));
  assert.equal(parsed.DATABASE_URL, "postgresql://user:p@ss=word@db.example/postgres?sslmode=verify-full");
  assert.equal(parsed.BYBIT_ENV, "testnet");
  assert.equal(parsed.BYBIT_API_SECRET, "abc\\def");
});

test("parser rejects unsupported and duplicate variables", () => {
  assert.throws(() => parseEnvironmentFile("BYBIT_ENV=testnet\nBYBIT_ENV=testnet"), /duplicate/);
  assert.throws(() => parseEnvironmentFile("BYBIT_BASE_URL=https:\/\/example.invalid"), /unsupported/);
});

test("loader finds the portable sidecar and does not override explicit variables", () => {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-env-test-"));
  try {
    const envPath = path.join(temporaryDirectory, ".env");
    fs.writeFileSync(envPath, "DATABASE_URL=file-value\nBYBIT_ENV=testnet\n", { encoding: "utf8", mode: 0o600 });
    const environment = { PORTABLE_EXECUTABLE_DIR: temporaryDirectory, DATABASE_URL: "explicit-value" };
    const candidates = portableEnvironmentCandidates({
      packaged: true,
      sourceDirectory: __dirname,
      environment,
      cwd: path.join(temporaryDirectory, "other"),
    });
    const result = loadFirstEnvironmentFile(candidates, environment);
    assert.equal(result.filePath, envPath);
    assert.equal(result.loaded, 1);
    assert.equal(environment.DATABASE_URL, "explicit-value");
    assert.equal(environment.BYBIT_ENV, "testnet");
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});
