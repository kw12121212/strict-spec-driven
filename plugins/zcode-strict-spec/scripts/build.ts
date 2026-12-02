/**
 * Pure output-planning build script for the zcode-strict-spec plugin.
 *
 * `planBuildOutputs()` builds `dist/server.js` (ESM for Node) and a single
 * self-contained `dist/panel.html` (template + inlined browser IIFE bundle)
 * entirely in memory without touching disk, so test suites can assert
 * byte-identity against tracked `dist/` outputs deterministically.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface PlannedOutput {
  readonly path: string;
  readonly text: string;
}

const DEFAULT_PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT_SLOT = "<!-- PANEL_SCRIPT -->";
let buildQueue: Promise<unknown> = Promise.resolve();

function escapeInlineScript(script: string): string {
  // Prevent a literal `</script>` inside a bundled dependency string from closing the script element.
  return script.replace(/<\/script/giu, "<\\/script");
}

function normalizeNewlines(text: string): string {
  return text.replace(/\r\n/gu, "\n");
}

/**
 * Produce the exact built outputs (`server.js` and `panel.html`) in memory.
 * Serialized around `process.chdir(resolvedRoot)` so Bun.build's cwd-relative
 * module comments stay byte-identical regardless of caller working directory.
 */
export function planBuildOutputs(pluginRoot: string = DEFAULT_PLUGIN_ROOT): Promise<readonly PlannedOutput[]> {
  const run = buildQueue.then(() => runPlanBuildOutputs(pluginRoot), () => runPlanBuildOutputs(pluginRoot));
  buildQueue = run.then(() => undefined, () => undefined);
  return run;
}

async function runPlanBuildOutputs(pluginRoot: string): Promise<readonly PlannedOutput[]> {
  const resolvedRoot = path.resolve(pluginRoot);
  const serverEntry = path.join(resolvedRoot, "src", "server.ts");
  const panelEntry = path.join(resolvedRoot, "src", "panel", "panel.ts");
  const templatePath = path.join(resolvedRoot, "src", "panel", "template.html");

  const previousCwd = process.cwd();
  let serverBuild: Awaited<ReturnType<typeof Bun.build>>;
  let panelBuild: Awaited<ReturnType<typeof Bun.build>>;
  try {
    // Bun.build emits module path comments relative to process.cwd(); pinning cwd
    // to pluginRoot keeps planned output byte-identical regardless of caller cwd.
    process.chdir(resolvedRoot);
    serverBuild = await Bun.build({
      entrypoints: [serverEntry],
      root: resolvedRoot,
      target: "node",
      format: "esm",
      minify: false,
      sourcemap: "none",
    });
    panelBuild = await Bun.build({
      entrypoints: [panelEntry],
      root: resolvedRoot,
      target: "browser",
      format: "iife",
      minify: false,
      sourcemap: "none",
    });
  } finally {
    process.chdir(previousCwd);
  }
  if (!serverBuild.success || serverBuild.outputs.length === 0) {
    const details = serverBuild.logs.map((log) => log.message).join("\n");
    throw new Error(`zcode-strict-spec server build failed:\n${details}`);
  }
  const serverText = normalizeNewlines(await serverBuild.outputs[0].text());

  if (!panelBuild.success || panelBuild.outputs.length === 0) {
    const details = panelBuild.logs.map((log) => log.message).join("\n");
    throw new Error(`zcode-strict-spec panel build failed:\n${details}`);
  }
  const panelScript = escapeInlineScript(normalizeNewlines(await panelBuild.outputs[0].text()));

  const template = normalizeNewlines(readFileSync(templatePath, "utf8"));
  if (!template.includes(SCRIPT_SLOT)) {
    throw new Error(`Panel template is missing ${SCRIPT_SLOT}: ${templatePath}`);
  }
  const panelHtml = template.replace(SCRIPT_SLOT, () => `<script>\n${panelScript}\n</script>`);

  return [
    { path: "server.js", text: serverText },
    { path: "panel.html", text: panelHtml },
  ];
}

export async function writeBuildOutputs(pluginRoot: string = DEFAULT_PLUGIN_ROOT): Promise<readonly PlannedOutput[]> {
  const outputs = await planBuildOutputs(pluginRoot);
  const distDir = path.join(path.resolve(pluginRoot), "dist");
  mkdirSync(distDir, { recursive: true });
  for (const output of outputs) {
    const target = path.join(distDir, output.path);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, output.text, "utf8");
  }
  return outputs;
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (invokedPath === path.resolve(fileURLToPath(import.meta.url))) {
  writeBuildOutputs()
    .then((outputs) => {
      for (const output of outputs) {
        console.log(`[zcode-strict-spec build] dist/${output.path} (${output.text.length} bytes)`);
      }
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.stack ?? error.message : String(error));
      process.exit(1);
    });
}
