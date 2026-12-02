/**
 * Stdio JSON-RPC smoke check against the built `dist/server.js`.
 *
 * Drives the built MCP server exactly as the ZCode host does: initialize,
 * tools/list, workspace_status, workspace_tree, read_document, path-escape
 * refusal, invalid root refusal, open_viewer/show_in_viewer _meta.ui.surface,
 * report_view/get_view/release_view round-trip, and ui:// panel resource read.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(here, "..");
const repoRoot = path.resolve(pluginRoot, "..", "..");
const serverEntry = path.join(pluginRoot, "dist", "server.js");

const child = spawn(process.execPath, [serverEntry], {
  cwd: repoRoot,
  env: { ...process.env, ZCODE_SS_WORKSPACE_ROOT: "" },
  stdio: ["pipe", "pipe", "pipe"],
});

let stderrText = "";
child.stderr.on("data", (chunk) => {
  stderrText += String(chunk);
});

let nextId = 1;
const pending = new Map();
let buffer = "";

child.stdout.on("data", (chunk) => {
  buffer += String(chunk);
  const lines = buffer.split("\n");
  buffer = lines.pop() ?? "";
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    let message;
    try {
      message = JSON.parse(trimmed);
    } catch {
      continue;
    }
    const waiter = pending.get(message.id);
    if (waiter !== undefined) {
      pending.delete(message.id);
      waiter(message);
    }
  }
});

function request(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`timeout waiting for ${method}`));
    }, 15_000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error !== undefined) {
        reject(new Error(JSON.stringify(message.error)));
      } else {
        resolve(message.result);
      }
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  });
}

const failures = [];
function check(name, ok, detail = "") {
  if (!ok) {
    failures.push(`${name}${detail ? ` (${detail})` : ""}`);
  }
}

try {
  const init = await request("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "zcode-strict-spec-smoke", version: "0.1.0" },
  });
  check("initialize serverInfo", init?.serverInfo?.name === "zcode-strict-spec", JSON.stringify(init?.serverInfo));
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);

  const listed = await request("tools/list", {});
  const names = (listed.tools ?? []).map((tool) => tool.name);
  const expectedTools = [
    "workspace_status",
    "workspace_tree",
    "expand_group",
    "read_document",
    "open_viewer",
    "show_in_viewer",
    "get_view",
    "report_view",
    "release_view",
  ];
  check("tool roster exact", JSON.stringify(names) === JSON.stringify(expectedTools), names.join(","));
  const appOnly = ["expand_group", "report_view", "release_view"];
  for (const name of appOnly) {
    const vis = listed.tools.find((tool) => tool.name === name)?._meta?.ui?.visibility;
    check(`app-only visibility (${name})`, JSON.stringify(vis) === JSON.stringify(["app"]), JSON.stringify(vis));
  }
  for (const name of ["open_viewer", "show_in_viewer"]) {
    const uiMeta = listed.tools.find((tool) => tool.name === name)?._meta?.ui;
    check(
      `panel-opening _meta.ui in tools/list (${name})`,
      uiMeta?.resourceUri === "ui://zcode-strict-spec/panel.html"
        && uiMeta?.surface === "strict-spec-viewer"
        && JSON.stringify(uiMeta?.visibility) === JSON.stringify(["model", "app"]),
      JSON.stringify(uiMeta),
    );
  }

  const status = await request("tools/call", { name: "workspace_status", arguments: {} });
  check("workspace_status locates repo", status.structuredContent?.workspaceExists === true);

  const treeResp = await request("tools/call", { name: "workspace_tree", arguments: {} });
  const tree = treeResp.structuredContent?.tree;
  check("workspace_tree ready", tree?.status === "ready");
  const familyIds = (tree?.families ?? []).map((f) => f.family);
  check("families start with config/architecture/roadmap/changes", familyIds.slice(0, 4).join(",") === "config,architecture,roadmap,changes", familyIds.join(","));
  const changesFamily = (tree?.families ?? []).find((f) => f.family === "changes");
  const changesArchive = (changesFamily?.children ?? []).find((c) => c.path === ".strict-spec-driven/changes/archive");
  check("changes/archive collapsed and unread", changesArchive?.archived === true && changesArchive?.loaded === false);

  const configDoc = await request("tools/call", {
    name: "read_document",
    arguments: { path: ".strict-spec-driven/config.yaml" },
  });
  check(
    "read_document parses config.yaml",
    configDoc.structuredContent?.ok === true
      && configDoc.structuredContent?.artifactType === "workflow_config"
      && typeof configDoc.structuredContent?.raw === "string"
      && configDoc.structuredContent.raw.includes("strict-spec-driven/config/v1"),
  );

  const escaped = await request("tools/call", {
    name: "read_document",
    arguments: { path: "../package.json" },
  });
  check("path traversal refused", escaped.structuredContent?.ok === false && escaped.structuredContent?.error?.code === "outside-workspace");

  const invalidRoot = await request("tools/call", {
    name: "workspace_tree",
    arguments: { root: "relative/not-allowed" },
  });
  check(
    "invalid root override refused without fallback",
    invalidRoot.structuredContent?.workspaceExists === false && typeof invalidRoot.structuredContent?.rootError === "string",
  );

  const opened = await request("tools/call", {
    name: "open_viewer",
    arguments: { path: ".strict-spec-driven/config.yaml", note: "Smoke check" },
  });
  check(
    "open_viewer returns structured surface and path",
    opened.structuredContent?.opened === true
      && opened.structuredContent?.surface === "strict-spec-viewer"
      && opened.structuredContent?.path === ".strict-spec-driven/config.yaml",
  );

  const shown = await request("tools/call", {
    name: "show_in_viewer",
    arguments: { path: ".strict-spec-driven/specs/INDEX.yaml" },
  });
  check(
    "show_in_viewer returns structured surface and path",
    shown.structuredContent?.surface === "strict-spec-viewer"
      && shown.structuredContent?.path === ".strict-spec-driven/specs/INDEX.yaml",
  );

  await request("tools/call", {
    name: "report_view",
    arguments: {
      viewId: "smoke-view",
      root: repoRoot,
      path: ".strict-spec-driven/config.yaml",
      artifactType: "workflow_config",
      viewMode: "structured",
    },
  });
  const gotView = await request("tools/call", { name: "get_view", arguments: {} });
  check("get_view returns reported path", gotView.structuredContent?.hasPanel === true && gotView.structuredContent?.path === ".strict-spec-driven/config.yaml");

  await request("tools/call", { name: "release_view", arguments: { viewId: "smoke-view" } });
  const afterRelease = await request("tools/call", { name: "get_view", arguments: {} });
  check("release_view clears panel report", afterRelease.structuredContent?.hasPanel === false);

  const resources = await request("resources/list", {});
  const panelRes = (resources.resources ?? []).find((res) => res.uri === "ui://zcode-strict-spec/panel.html");
  check("panel resource listed with mcp-app mimeType", panelRes?.mimeType === "text/html;profile=mcp-app");

  const panelRead = await request("resources/read", { uri: "ui://zcode-strict-spec/panel.html" });
  const html = panelRead.contents?.[0]?.text ?? "";
  check(
    "panel HTML self-contained",
    panelRead.contents?.[0]?.mimeType === "text/html;profile=mcp-app"
      && html.startsWith("<!doctype html>")
      && html.includes("<script>")
      && !/<script[^>]+src=/iu.test(html)
      && !/<link[^>]+href=["']https?:/iu.test(html),
    `${html.length} bytes`,
  );
} catch (error) {
  failures.push(`unexpected error: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  child.stdin.end();
  child.kill();
}

if (failures.length > 0) {
  console.error(`zcode-strict-spec smoke FAIL (${failures.length}):\n- ${failures.join("\n- ")}`);
  if (stderrText.trim().length > 0) {
    console.error(`server stderr:\n${stderrText}`);
  }
  process.exit(1);
}
console.log("zcode-strict-spec smoke PASS (all stdio JSON-RPC checks green)");
