import { rm } from "node:fs/promises";

const userAgent = process.env.npm_config_user_agent ?? "";
if (!userAgent.startsWith("pnpm/")) {
  console.error("This workspace requires pnpm. Run: corepack pnpm install");
  process.exit(1);
}

await Promise.all([
  rm(new URL("../package-lock.json", import.meta.url), { force: true }),
  rm(new URL("../yarn.lock", import.meta.url), { force: true }),
]);
