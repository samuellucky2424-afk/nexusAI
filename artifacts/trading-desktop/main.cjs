"use strict";

const { app, BrowserWindow, session } = require("electron");
const { randomBytes } = require("node:crypto");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const net = require("node:net");
const path = require("node:path");
const { loadFirstEnvironmentFile, portableEnvironmentCandidates } = require("./env-loader.cjs");

app.enableSandbox();

const isPackaged = app.isPackaged;
const resourcesRoot = isPackaged ? process.resourcesPath : __dirname;
const webRoot = isPackaged
  ? path.join(resourcesRoot, "web")
  : path.resolve(__dirname, "..", "trading-robot", "dist", "public");
const apiEntry = isPackaged
  ? path.join(resourcesRoot, "api", "index.cjs")
  : path.resolve(__dirname, "..", "api-server", "dist", "index.cjs");

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const MIME_TYPES = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".ico", "image/x-icon"],
  [".jpeg", "image/jpeg"],
  [".jpg", "image/jpeg"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
  [".webp", "image/webp"],
  [".woff", "font/woff"],
  [".woff2", "font/woff2"],
]);

let desktopServer;
let apiChild;
let apiTarget;
let proxyApiKey;
let appOrigin;
let isShuttingDown = false;
let environmentLoaded = false;

function appendLog(message) {
  const timestamp = new Date().toISOString();
  const line = `[${timestamp}] ${String(message).replace(/[\r\n]+/g, " ")}\n`;
  try {
    fs.mkdirSync(app.getPath("userData"), { recursive: true });
    fs.appendFileSync(path.join(app.getPath("userData"), "desktop.log"), line, "utf8");
  } catch {
    // Logging must never keep the trading client from failing closed.
  }
}

function sendJson(response, statusCode, body) {
  const payload = Buffer.from(JSON.stringify(body), "utf8");
  response.writeHead(statusCode, {
    "cache-control": "no-store",
    "content-length": payload.length,
    "content-type": "application/json; charset=utf-8",
    "x-content-type-options": "nosniff",
  });
  response.end(payload);
}

function reserveLoopbackPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Could not reserve a loopback port"));
        return;
      }
      const { port } = address;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

function parseConfiguredApiUrl(rawValue) {
  if (!rawValue || rawValue.trim() === "") return undefined;
  const parsed = new URL(rawValue.trim());
  if (!new Set(["http:", "https:"]).has(parsed.protocol)) {
    throw new Error("NEXUS_API_URL must use http or https");
  }
  if (parsed.username || parsed.password) {
    throw new Error("NEXUS_API_URL must not contain credentials");
  }
  return parsed;
}

async function configureApi() {
  try {
    if (!environmentLoaded) {
      const candidates = portableEnvironmentCandidates({
        packaged: isPackaged,
        sourceDirectory: __dirname,
      });
      const loaded = loadFirstEnvironmentFile(candidates);
      environmentLoaded = true;
      if (loaded) appendLog(`Loaded ${loaded.loaded} environment values from ${loaded.filePath}`);
      else appendLog("No .env sidecar found; using process environment only");
    }
    const externalApi = parseConfiguredApiUrl(process.env.NEXUS_API_URL);
    if (externalApi) {
      apiTarget = externalApi;
      proxyApiKey = process.env.NEXUS_API_KEY?.trim() || undefined;
      appendLog(`Using explicitly configured API origin ${externalApi.origin}`);
      return;
    }

    if (!process.env.DATABASE_URL?.trim()) {
      appendLog("API disabled: set DATABASE_URL for the bundled API or NEXUS_API_URL for an external API");
      return;
    }

    if (!fs.existsSync(apiEntry)) {
      throw new Error(`Bundled API entry was not found at ${apiEntry}`);
    }

    const port = await reserveLoopbackPort();
    proxyApiKey = randomBytes(32).toString("hex");
    apiTarget = new URL(`http://127.0.0.1:${port}`);
    apiChild = spawn(process.execPath, [apiEntry], {
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: "1",
        NEXUS_API_KEY: proxyApiKey,
        NODE_ENV: "production",
        PORT: String(port),
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    apiChild.stdout?.on("data", (chunk) => appendLog(`API: ${chunk.toString("utf8").trim()}`));
    apiChild.stderr?.on("data", (chunk) => appendLog(`API error: ${chunk.toString("utf8").trim()}`));
    apiChild.once("error", (error) => appendLog(`API process error: ${error.message}`));
    apiChild.once("exit", (code, signal) => {
      appendLog(`API process exited (code=${code ?? "none"}, signal=${signal ?? "none"})`);
      apiChild = undefined;
      if (!isShuttingDown) apiTarget = undefined;
    });
    appendLog(`Started bundled API on loopback port ${port}`);
  } catch (error) {
    apiTarget = undefined;
    proxyApiKey = undefined;
    appendLog(`API disabled: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function proxyApiRequest(request, response) {
  if (!apiTarget) {
    const pathname = new URL(request.url ?? "/", "http://desktop.invalid").pathname;
    if (pathname === "/api/readyz") {
      sendJson(response, 503, {
        status: "not_ready",
        database: "unavailable",
        executionEnvironment: "disabled",
        timestamp: new Date().toISOString(),
        detail: "Desktop API is not configured. Set DATABASE_URL or NEXUS_API_URL before launch.",
      });
      return;
    }
    sendJson(response, 503, {
      error: "Desktop API is not configured",
      detail: "Set DATABASE_URL for the bundled API or NEXUS_API_URL for an external API.",
    });
    return;
  }

  const target = new URL(request.url ?? "/api", apiTarget);
  const transport = target.protocol === "https:" ? https : http;
  const headers = { ...request.headers, host: target.host };
  delete headers.connection;
  delete headers.origin;
  delete headers.referer;
  delete headers["sec-fetch-dest"];
  delete headers["sec-fetch-mode"];
  delete headers["sec-fetch-site"];
  delete headers["sec-fetch-user"];
  if (proxyApiKey && !headers["x-nexus-api-key"]) {
    headers["x-nexus-api-key"] = proxyApiKey;
  }

  const proxyRequest = transport.request(target, {
    method: request.method,
    headers,
    timeout: 30_000,
  }, (proxyResponse) => {
    const responseHeaders = { ...proxyResponse.headers };
    delete responseHeaders.connection;
    delete responseHeaders["content-security-policy"];
    response.writeHead(proxyResponse.statusCode ?? 502, responseHeaders);
    proxyResponse.pipe(response);
  });

  proxyRequest.once("timeout", () => proxyRequest.destroy(new Error("API request timed out")));
  proxyRequest.once("error", (error) => {
    appendLog(`API proxy error: ${error.message}`);
    if (!response.headersSent) {
      sendJson(response, 503, { error: "Trading API unavailable", detail: error.message });
    } else {
      response.destroy(error);
    }
  });
  request.pipe(proxyRequest);
}

function safeStaticPath(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return undefined;
  }
  const relativePath = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
  const candidate = path.resolve(webRoot, relativePath);
  const rootPrefix = `${path.resolve(webRoot)}${path.sep}`;
  return candidate.startsWith(rootPrefix) ? candidate : undefined;
}

function serveStatic(request, response) {
  if (!new Set(["GET", "HEAD"]).has(request.method ?? "GET")) {
    sendJson(response, 405, { error: "Method not allowed" });
    return;
  }

  const pathname = new URL(request.url ?? "/", "http://desktop.invalid").pathname;
  const candidate = safeStaticPath(pathname);
  if (!candidate) {
    sendJson(response, 400, { error: "Invalid path" });
    return;
  }

  let filePath = candidate;
  try {
    if (!fs.statSync(filePath).isFile()) throw new Error("Not a file");
  } catch {
    if (path.extname(pathname)) {
      sendJson(response, 404, { error: "Asset not found" });
      return;
    }
    filePath = path.join(webRoot, "index.html");
  }

  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    sendJson(response, 500, { error: "Desktop web bundle is missing" });
    return;
  }

  response.writeHead(200, {
    "cache-control": path.extname(filePath) === ".html" ? "no-store" : "public, max-age=31536000, immutable",
    "content-length": stat.size,
    "content-security-policy": CONTENT_SECURITY_POLICY,
    "content-type": MIME_TYPES.get(path.extname(filePath).toLowerCase()) ?? "application/octet-stream",
    "cross-origin-opener-policy": "same-origin",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
  });
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  fs.createReadStream(filePath).pipe(response);
}

async function startDesktopServer() {
  await configureApi();
  desktopServer = http.createServer((request, response) => {
    const requestOrigin = request.headers.origin;
    if (requestOrigin && requestOrigin !== appOrigin) {
      sendJson(response, 403, { error: "Cross-origin request denied" });
      return;
    }
    const pathname = new URL(request.url ?? "/", "http://desktop.invalid").pathname;
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      proxyApiRequest(request, response);
      return;
    }
    serveStatic(request, response);
  });
  desktopServer.on("clientError", (_error, socket) => socket.end("HTTP/1.1 400 Bad Request\r\n\r\n"));

  await new Promise((resolve, reject) => {
    desktopServer.once("error", reject);
    desktopServer.listen(0, "127.0.0.1", () => resolve());
  });
  const address = desktopServer.address();
  if (!address || typeof address === "string") throw new Error("Desktop server did not bind to loopback");
  appOrigin = `http://127.0.0.1:${address.port}`;
  appendLog(`Desktop UI listening at ${appOrigin}`);
  return `${appOrigin}/`;
}

function createWindow(url) {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: "#090d18",
    autoHideMenuBar: true,
    title: "NexusAI Trading Robot",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event, targetUrl) => {
    if (!targetUrl.startsWith(`${appOrigin}/`)) event.preventDefault();
  });
  window.webContents.on("render-process-gone", (_event, details) => {
    appendLog(`Renderer process exited: ${details.reason}`);
  });
  window.once("ready-to-show", () => window.show());
  void window.loadURL(url);
  return window;
}

function stopServices() {
  isShuttingDown = true;
  if (desktopServer) {
    desktopServer.close();
    desktopServer = undefined;
  }
  if (apiChild) {
    apiChild.kill();
    apiChild = undefined;
  }
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const window = BrowserWindow.getAllWindows()[0];
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });

  app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    try {
      const url = await startDesktopServer();
      createWindow(url);
    } catch (error) {
      appendLog(`Desktop startup failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
      app.quit();
    }
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0 && appOrigin) createWindow(`${appOrigin}/`);
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", stopServices);
}
