"use strict";

const fs = require("node:fs");
const path = require("node:path");

const MAX_ENV_BYTES = 64 * 1024;
const ALLOWED_KEYS = new Set([
  "ALLOW_TESTNET_EXECUTION",
  "BYBIT_API_KEY",
  "BYBIT_API_SECRET",
  "BYBIT_ENV",
  "BYBIT_MARKET_ENV",
  "DATABASE_URL",
  "NEXUS_API_KEY",
  "NEXUS_API_URL",
]);

function parseQuotedValue(value, quote, lineNumber) {
  if (!value.endsWith(quote) || value.length < 2) {
    throw new Error(`Invalid .env line ${lineNumber}: unterminated quoted value`);
  }
  const inner = value.slice(1, -1);
  if (quote === "'") return inner;
  return inner.replace(/\\([nrt"\\])/g, (_match, character) => ({
    n: "\n",
    r: "\r",
    t: "\t",
    '"': '"',
    "\\": "\\",
  })[character]);
}

function parseEnvironmentFile(contents) {
  if (Buffer.byteLength(contents, "utf8") > MAX_ENV_BYTES) {
    throw new Error(`.env file exceeds ${MAX_ENV_BYTES} bytes`);
  }
  const result = {};
  const lines = contents.replace(/^\uFEFF/, "").split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const lineNumber = index + 1;
    const trimmed = lines[index].trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const assignment = trimmed.startsWith("export ") ? trimmed.slice(7).trimStart() : trimmed;
    const separator = assignment.indexOf("=");
    if (separator <= 0) throw new Error(`Invalid .env line ${lineNumber}: expected KEY=VALUE`);
    const key = assignment.slice(0, separator).trim();
    if (!/^[A-Z][A-Z0-9_]*$/.test(key)) {
      throw new Error(`Invalid .env line ${lineNumber}: invalid variable name`);
    }
    if (!ALLOWED_KEYS.has(key)) {
      throw new Error(`Invalid .env line ${lineNumber}: unsupported variable ${key}`);
    }
    if (Object.hasOwn(result, key)) {
      throw new Error(`Invalid .env line ${lineNumber}: duplicate variable ${key}`);
    }
    const rawValue = assignment.slice(separator + 1).trim();
    const value = rawValue.startsWith('"') || rawValue.startsWith("'")
      ? parseQuotedValue(rawValue, rawValue[0], lineNumber)
      : rawValue;
    if (value.includes("\0")) throw new Error(`Invalid .env line ${lineNumber}: NUL is not allowed`);
    result[key] = value;
  }
  return result;
}

function uniqueResolvedPaths(candidates) {
  return [...new Set(candidates.filter(Boolean).map((candidate) => path.resolve(candidate)))];
}

function portableEnvironmentCandidates({ packaged, sourceDirectory, environment = process.env, cwd = process.cwd() }) {
  const portableDirectory = environment.PORTABLE_EXECUTABLE_DIR?.trim();
  const portableFile = environment.PORTABLE_EXECUTABLE_FILE?.trim();
  return uniqueResolvedPaths([
    environment.NEXUS_ENV_FILE?.trim(),
    portableDirectory && path.join(portableDirectory, ".env"),
    portableFile && path.join(path.dirname(portableFile), ".env"),
    path.join(cwd, ".env"),
    !packaged && path.resolve(sourceDirectory, "..", "..", ".env"),
  ]);
}

function loadFirstEnvironmentFile(candidates, target = process.env) {
  const filePath = uniqueResolvedPaths(candidates).find((candidate) => fs.existsSync(candidate));
  if (!filePath) return undefined;
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) throw new Error(`Environment path is not a file: ${filePath}`);
  if (stat.size > MAX_ENV_BYTES) throw new Error(`.env file exceeds ${MAX_ENV_BYTES} bytes`);
  const parsed = parseEnvironmentFile(fs.readFileSync(filePath, "utf8"));
  let loaded = 0;
  for (const [key, value] of Object.entries(parsed)) {
    // An explicitly supplied process variable always wins over the file.
    if (target[key] == null || target[key] === "") {
      target[key] = value;
      loaded += 1;
    }
  }
  return { filePath, loaded, defined: Object.keys(parsed).length };
}

module.exports = {
  loadFirstEnvironmentFile,
  parseEnvironmentFile,
  portableEnvironmentCandidates,
};
