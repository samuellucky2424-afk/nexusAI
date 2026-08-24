"use strict";

const fs = require("node:fs");
const path = require("node:path");

const source = path.join(__dirname, ".env.example");
const destinationDirectory = path.join(__dirname, "dist");
const exampleDestination = path.join(destinationDirectory, ".env.example");
const localDestination = path.join(destinationDirectory, ".env");

fs.mkdirSync(destinationDirectory, { recursive: true });
fs.copyFileSync(source, exampleDestination);
if (!fs.existsSync(localDestination)) {
  fs.copyFileSync(source, localDestination);
  try {
    fs.chmodSync(localDestination, 0o600);
  } catch {
    // Windows may enforce access through ACLs instead of POSIX file modes.
  }
}
