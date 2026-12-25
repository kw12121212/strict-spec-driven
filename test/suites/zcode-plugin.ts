import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ROOT, runCommand, TestContext } from "../support/harness.js";
import { planBuildOutputs } from "../../plugins/zcode-strict-spec/scripts/build.ts";
import {
  expandTreeGroup,
  loadDocumentForViewer,
  loadWorkspaceTree,
  mapBounded,
} from "../../plugins/zcode-strict-spec/src/model/discovery.ts";
import { realReadOnlyFsPort, workflowDirExistsAt } from "../../plugins/zcode-strict-spec/src/model/fsPort.ts";
import type { DirEntry, ReadOnlyFsPort } from "../../plugins/zcode-strict-spec/src/model/fsPort.ts";
import { parseStrictYaml } from "../../plugins/zcode-strict-spec/src/model/loader.ts";
import { FAMILY_ORDER } from "../../plugins/zcode-strict-spec/src/model/nodes.ts";
import type { DocumentRecord, TreeState } from "../../plugins/zcode-strict-spec/src/model/nodes.ts";
import {
  collectCandidates,
  locateWorkspace,
  normalizeWorkflowRelativePath,
  parsePanelRoot,
} from "../../plugins/zcode-strict-spec/src/model/root.ts";
import type { DomLikeDocument, DomLikeElement, DomLikeNode } from "../../plugins/zcode-strict-spec/src/panel/dom.ts";
import {
  renderDedicatedOrGeneric,
  renderParseErrorView,
  renderReadErrorView,
  renderSourceView,
} from "../../plugins/zcode-strict-spec/src/panel/renderDocument.ts";
import {
  buildTools,
  createViewerState,
  PANEL_URI,
  PLUGIN_ID,
  PLUGIN_VERSION,
  SURFACE_ID,
} from "../../plugins/zcode-strict-spec/src/server.ts";
import type { ServerDeps } from "../../plugins/zcode-strict-spec/src/server.ts";
import { en, translate, zh } from "../../plugins/zcode-strict-spec/src/view/locales.ts";
import { resolveHostLocale, resolveHostTheme } from "../../plugins/zcode-strict-spec/src/view/hostContext.ts";
import { requirementAnchor } from "../../plugins/zcode-strict-spec/src/view/specParts.ts";
import {
  attachGroupChildren,
  clickOutcomeFor,
  flattenTreeRows,
  keyOutcomeFor,
  locateTargetAncestors,
} from "../../plugins/zcode-strict-spec/src/view/treeRows.ts";

const PLUGIN_ROOT = path.join(ROOT, "plugins", "zcode-strict-spec");
const EXAMPLES_ROOT = path.join(ROOT, "examples", "strict-spec-driven");

// ---------------------------------------------------------------------------
// Static read-only & XSS safety scanner (tested with positive & negative probes)

export interface SourceSafetyFinding {
  readonly path: string;
  readonly category: "fs-write" | "html-sink";
  readonly match: string;
}

const FS_WRITE_PATTERN = /\b(?:writeFile|writeFileSync|appendFile|appendFileSync|mkdir|mkdirSync|rm|rmSync|unlink|unlinkSync|rename|renameSync|copyFile|copyFileSync|createWriteStream|openSync)\b/u;
const HTML_SINK_PATTERN = /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/u;

export function inspectReadOnlyAndSafeSources(
  files: ReadonlyArray<{ readonly path: string; readonly text: string }>,
): SourceSafetyFinding[] {
  const findings: SourceSafetyFinding[] = [];
  for (const file of files) {
    // Strip block comments and line comments so explanatory docstrings do not cause false positives,
    // while keeping all executable code and string literals intact.
    const code = file.text
      .replace(/\/\*[\s\S]*?\*\//gu, "")
      .replace(/(^|[^:])\/\/.*$/gmu, "$1");
    const fsHit = FS_WRITE_PATTERN.exec(code);
    if (fsHit !== null) {
      findings.push({ path: file.path, category: "fs-write", match: fsHit[0] });
    }
    const htmlHit = HTML_SINK_PATTERN.exec(code);
    if (htmlHit !== null) {
      findings.push({ path: file.path, category: "html-sink", match: htmlHit[0] });
    }
  }
  return findings;
}

function collectTsSources(dir: string, base: string): Array<{ path: string; text: string }> {
  const results: Array<{ path: string; text: string }> = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsSources(full, base));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      results.push({
        path: path.relative(base, full).replaceAll("\\", "/"),
        text: readFileSync(full, "utf8"),
      });
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// Lightweight virtual DOM for interactive renderer & click-path assertions

interface TestTextNode extends DomLikeNode {
  readonly kind: "text";
  textContent: string;
}

interface TestElement extends DomLikeElement {
  readonly kind: "element";
  readonly tag: string;
  readonly attrs: Record<string, string>;
  readonly children: Array<TestElement | TestTextNode>;
  readonly listeners: Record<string, Array<(event: unknown) => void>>;
  textContent: string | null;
}

function createTestDocument(): DomLikeDocument {
  return {
    createElement(tag: string): TestElement {
      const node: TestElement = {
        kind: "element",
        tag,
        attrs: {},
        children: [],
        listeners: {},
        textContent: null,
        setAttribute(name: string, value: string) {
          this.attrs[name] = value;
        },
        appendChild(child: DomLikeNode): DomLikeNode {
          this.children.push(child as TestElement | TestTextNode);
          return child;
        },
        addEventListener(type: string, listener: (event: unknown) => void) {
          (this.listeners[type] ??= []).push(listener);
        },
        style: {
          setProperty() {},
        },
      };
      return node;
    },
    createTextNode(text: string): TestTextNode {
      return { kind: "text", textContent: text };
    },
  };
}

function collectText(node: TestElement | TestTextNode): string {
  if (node.kind === "text") return node.textContent;
  return node.children.map(collectText).join(" ");
}

function findElements(root: TestElement, predicate: (el: TestElement) => boolean): TestElement[] {
  const out: TestElement[] = [];
  const visit = (el: TestElement): void => {
    if (predicate(el)) out.push(el);
    for (const child of el.children) {
      if (child.kind === "element") visit(child);
    }
  };
  visit(root);
  return out;
}

// ---------------------------------------------------------------------------
// In-memory fake ReadOnlyFsPort for deterministic discovery & archive tests

function createFakeFsPort(
  files: Readonly<Record<string, string>>,
  options: { readonly capDirs?: Readonly<Record<string, number>> } = {},
): {
  port: ReadOnlyFsPort;
  listedDirs: string[];
  readFiles: string[];
} {
  const listedDirs: string[] = [];
  const readFiles: string[] = [];
  const dirMap = new Map<string, Map<string, "file" | "directory">>();

  const ensureDir = (dirPath: string): Map<string, "file" | "directory"> => {
    let bucket = dirMap.get(dirPath);
    if (bucket === undefined) {
      bucket = new Map();
      dirMap.set(dirPath, bucket);
    }
    return bucket;
  };

  for (const filePath of Object.keys(files)) {
    const parts = filePath.split("/");
    for (let i = 1; i < parts.length; i += 1) {
      const parent = parts.slice(0, i).join("/");
      const child = parts[i];
      const kind = i === parts.length - 1 ? "file" : "directory";
      ensureDir(parent).set(child, kind);
      if (kind === "directory") {
        ensureDir(`${parent}/${child}`);
      }
    }
  }

  const port: ReadOnlyFsPort = {
    async listDir(relativePath: string) {
      listedDirs.push(relativePath);
      const bucket = dirMap.get(relativePath);
      if (bucket === undefined) {
        return { ok: false, code: "not-found" };
      }
      const entries: DirEntry[] = [...bucket.entries()]
        .map(([name, type]) => ({ name, type }))
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      const cap = options.capDirs?.[relativePath];
      const truncated = cap !== undefined && entries.length > cap;
      return {
        ok: true,
        listing: {
          path: relativePath,
          entries: truncated ? entries.slice(0, cap) : entries,
          truncated,
        },
      };
    },
    async readText(relativePath: string) {
      readFiles.push(relativePath);
      if (!(relativePath in files)) {
        return { ok: false, code: "not-found" };
      }
      return { ok: true, text: files[relativePath] };
    },
  };

  return { port, listedDirs, readFiles };
}

export async function runZcodePluginSuite(context: TestContext): Promise<void> {
  context.section("ZCode Strict Document Viewer Plugin");
  const assert = context.assert.bind(context);
  const assertEqual = <T>(actual: T, expected: T, label: string): void => {
    const actualJson = JSON.stringify(actual);
    const expectedJson = JSON.stringify(expected);
    assert(actualJson === expectedJson, label, `expected ${expectedJson}, got ${actualJson}`);
  };

  // -------------------------------------------------------------------------
  // 1. Static read-only & XSS safety scan (positive + negative probes)
  const srcFiles = collectTsSources(path.join(PLUGIN_ROOT, "src"), PLUGIN_ROOT);
  assert(srcFiles.length >= 15, `zcode-strict-spec src/ holds expected TypeScript modules (found ${srcFiles.length})`);
  const safetyFindings = inspectReadOnlyAndSafeSources(srcFiles);
  assertEqual(
    safetyFindings,
    [],
    "zcode-strict-spec src/ has zero write-capable fs calls and zero innerHTML/HTML sinks",
  );
  const negativeWriteProbe = inspectReadOnlyAndSafeSources([
    { path: "synthetic/writer.ts", text: 'import { writeFileSync } from "node:fs"; writeFileSync("x", "y");' },
  ]);
  assert(
    negativeWriteProbe.some((f) => f.category === "fs-write" && f.match === "writeFileSync"),
    "read-only safety scanner catches writeFileSync in synthetic negative probe",
  );
  const negativeHtmlProbe = inspectReadOnlyAndSafeSources([
    { path: "synthetic/panel.ts", text: "el.innerHTML = untrustedText;" },
  ]);
  assert(
    negativeHtmlProbe.some((f) => f.category === "html-sink" && f.match === "innerHTML"),
    "XSS safety scanner catches innerHTML in synthetic negative probe",
  );

  // -------------------------------------------------------------------------
  // 2. Root resolution & workflow path confinement
  const pinnedCandidates = collectCandidates({ workspaceRoot: "/pinned/project" }, "/cwd/project");
  assertEqual(
    pinnedCandidates.map((c) => c.source),
    ["config"],
    "explicit workspaceRoot is an exclusive pin with no cwd fallback",
  );
  const pinnedMiss = await locateWorkspace(pinnedCandidates, async () => false);
  assertEqual(pinnedMiss.root, null, "exclusive pinned workspaceRoot without .strict-spec-driven/ yields empty state");
  assertEqual(pinnedMiss.candidates.length, 1, "exclusive pin probes only the configured path");

  const unexpandedCandidates = collectCandidates({ workspaceRoot: "${user_config.workspaceRoot}" }, "/cwd/project");
  assertEqual(
    unexpandedCandidates.map((c) => c.source),
    ["server-cwd"],
    "unexpanded userConfig placeholder falls back to server-cwd",
  );

  assertEqual(parsePanelRoot("relative/path").kind, "invalid", "parsePanelRoot rejects relative path");
  assertEqual(parsePanelRoot("//server/share").kind, "invalid", "parsePanelRoot rejects UNC path");
  assertEqual(parsePanelRoot("\\\\?\\C:\\temp").kind, "invalid", "parsePanelRoot rejects Windows device path");
  assertEqual(parsePanelRoot("/valid/path\0bad").kind, "invalid", "parsePanelRoot rejects NUL byte");
  assertEqual(parsePanelRoot(`/${"a".repeat(5000)}`).kind, "invalid", "parsePanelRoot rejects oversized path");
  assertEqual(parsePanelRoot("/abs/project").kind, "ok", "parsePanelRoot accepts POSIX absolute path");
  assertEqual(parsePanelRoot("C:\\abs\\project").kind, "ok", "parsePanelRoot accepts Windows drive absolute path");

  assertEqual(
    normalizeWorkflowRelativePath(".strict-spec-driven/config.yaml"),
    { ok: true, path: ".strict-spec-driven/config.yaml" },
    "normalizeWorkflowRelativePath accepts canonical workflow file path",
  );
  assertEqual(
    normalizeWorkflowRelativePath("../package.json").ok,
    false,
    "normalizeWorkflowRelativePath rejects parent traversal",
  );
  assertEqual(
    normalizeWorkflowRelativePath(".strict-spec-driven/../package.json").ok,
    false,
    "normalizeWorkflowRelativePath rejects embedded .. traversal",
  );
  assertEqual(
    normalizeWorkflowRelativePath("src/server.ts").ok,
    false,
    "normalizeWorkflowRelativePath rejects paths outside .strict-spec-driven/",
  );
  assertEqual(
    normalizeWorkflowRelativePath("C:\\strict\\config.yaml").ok,
    false,
    "normalizeWorkflowRelativePath rejects Windows absolute paths",
  );

  // -------------------------------------------------------------------------
  // 3. Real ReadOnlyFsPort: truncation, UTF-8 gating, symlink & escape refusal
  const tempWs = mkdtempSync(path.join(tmpdir(), "zcode-strict-spec-fs-"));
  try {
    const wfRoot = path.join(tempWs, ".strict-spec-driven");
    mkdirSync(path.join(wfRoot, "specs", "demo"), { recursive: true });
    writeFileSync(path.join(wfRoot, "config.yaml"), "schema: strict-spec-driven/config/v1\n", "utf8");
    writeFileSync(path.join(wfRoot, "specs", "demo", "a.yaml"), "a: 1\n", "utf8");
    writeFileSync(path.join(wfRoot, "specs", "demo", "b.yaml"), "b: 2\n", "utf8");
    writeFileSync(path.join(wfRoot, "specs", "demo", "c.yaml"), "c: 3\n", "utf8");
    writeFileSync(path.join(wfRoot, "specs", "demo", "bad-utf8.yaml"), Buffer.from([0xff, 0xfe, 0xfd]));
    writeFileSync(path.join(tempWs, "outside-secret.txt"), "secret\n", "utf8");

    assertEqual(await workflowDirExistsAt(tempWs), true, "workflowDirExistsAt detects real .strict-spec-driven/ dir");

    const cappedPort = realReadOnlyFsPort(tempWs, { maxDirEntries: 2, maxFileBytes: 1024 });
    const cappedList = await cappedPort.listDir(".strict-spec-driven/specs/demo");
    assert(
      cappedList.ok && cappedList.listing.truncated && cappedList.listing.entries.length === 2,
      "realReadOnlyFsPort enforces maxDirEntries cap and marks listing truncated",
    );

    const badUtf8 = await cappedPort.readText(".strict-spec-driven/specs/demo/bad-utf8.yaml");
    assert(!badUtf8.ok && badUtf8.code === "not-text", "realReadOnlyFsPort rejects invalid UTF-8 bytes as not-text");

    const escapeRead = await cappedPort.readText(".strict-spec-driven/../outside-secret.txt");
    assert(!escapeRead.ok && escapeRead.code === "outside-workspace", "realReadOnlyFsPort blocks path traversal");

    // Attempt real symlink refusal when the OS allows creating symlinks without admin privilege
    const linkTarget = path.join(tempWs, "outside-secret.txt");
    const linkPath = path.join(wfRoot, "linked.yaml");
    let symlinkCreated = false;
    try {
      symlinkSync(linkTarget, linkPath, "file");
      symlinkCreated = true;
    } catch {
      symlinkCreated = false;
    }
    if (symlinkCreated) {
      const rootList = await cappedPort.listDir(".strict-spec-driven");
      assert(
        rootList.ok && !rootList.listing.entries.some((e) => e.name === "linked.yaml"),
        "realReadOnlyFsPort omits symlinks from directory listings",
      );
      const symRead = await cappedPort.readText(".strict-spec-driven/linked.yaml");
      assert(!symRead.ok && symRead.code === "symlink-refused", "realReadOnlyFsPort refuses reading symlinked file");
    }
  } finally {
    rmSync(tempWs, { recursive: true, force: true });
  }

  // -------------------------------------------------------------------------
  // 4. 10-family discovery, lazy archives, declared labels/badges, archived milestone ownership, bounded concurrency
  const fakeWorkspace = createFakeFsPort(
    {
      ".strict-spec-driven/config.yaml": readFileSync(path.join(EXAMPLES_ROOT, "config.yaml"), "utf8"),
      ".strict-spec-driven/architecture.yaml": readFileSync(path.join(EXAMPLES_ROOT, "architecture.yaml"), "utf8"),
      ".strict-spec-driven/roadmap/INDEX.yaml": readFileSync(path.join(EXAMPLES_ROOT, "roadmap-index.yaml"), "utf8"),
      ".strict-spec-driven/roadmap/milestones/m1.yaml": readFileSync(path.join(EXAMPLES_ROOT, "roadmap-milestone.yaml"), "utf8"),
      ".strict-spec-driven/roadmap/planned-changes/pc1.yaml": readFileSync(path.join(EXAMPLES_ROOT, "planned-change.yaml"), "utf8"),
      ".strict-spec-driven/roadmap/archive/milestones/old-m.yaml": [
        "schema: strict-spec-driven/roadmap-milestone/v1",
        "schema_version: 1",
        "artifact_type: roadmap_milestone",
        "milestone:",
        "  old-milestone:",
        "    title: Archived Milestone Title",
        "order: 10",
        "status: complete",
      ].join("\n"),
      ".strict-spec-driven/roadmap/archive/planned-changes/old-pc.yaml": [
        "schema: strict-spec-driven/planned-change/v1",
        "schema_version: 1",
        "artifact_type: planned_change",
        "planned_change:",
        "  id: old-pc",
        "  milestone: old-milestone",
        "status: complete",
        "summary: Archived planned change",
      ].join("\n"),
      ".strict-spec-driven/changes/active-change/proposal.yaml": readFileSync(path.join(EXAMPLES_ROOT, "change-proposal.yaml"), "utf8"),
      ".strict-spec-driven/changes/active-change/tasks.yaml": readFileSync(path.join(EXAMPLES_ROOT, "task-list.yaml"), "utf8"),
      ".strict-spec-driven/changes/archive/2026-01-01-done/proposal.yaml": "artifact_type: change_proposal\nchange:\n  id: should-not-be-read\n",
      ".strict-spec-driven/scenes/INDEX.yaml": readFileSync(path.join(EXAMPLES_ROOT, "scenes-index.yaml"), "utf8"),
      ".strict-spec-driven/scenes/checkout/flow.yaml": readFileSync(path.join(EXAMPLES_ROOT, "scene.yaml"), "utf8"),
      ".strict-spec-driven/specs/INDEX.yaml": readFileSync(path.join(EXAMPLES_ROOT, "spec-index.yaml"), "utf8"),
      ".strict-spec-driven/specs/commerce/checkout.yaml": readFileSync(path.join(EXAMPLES_ROOT, "main-spec.yaml"), "utf8"),
      ".strict-spec-driven/tech/INDEX.yaml": readFileSync(path.join(EXAMPLES_ROOT, "tech-index.yaml"), "utf8"),
      ".strict-spec-driven/tech/coding.yaml": readFileSync(path.join(EXAMPLES_ROOT, "main-tech.yaml"), "utf8"),
      ".strict-spec-driven/lessons/INDEX.yaml": readFileSync(path.join(EXAMPLES_ROOT, "lessons-index.yaml"), "utf8"),
      ".strict-spec-driven/lessons/tooling/tip.yaml": readFileSync(path.join(EXAMPLES_ROOT, "lesson.yaml"), "utf8"),
    },
    { capDirs: { ".strict-spec-driven/changes/archive": 0 } },
  );

  const tree = await loadWorkspaceTree(fakeWorkspace.port);
  assertEqual(tree.status, "ready", "loadWorkspaceTree returns ready on populated workspace");
  assertEqual(
    tree.families.map((f) => f.family),
    ["config", "architecture", "roadmap", "changes", "scenes", "specs", "tech", "lessons"],
    "present families follow exact canonical order and omit absent sops/design-system",
  );
  assert(
    FAMILY_ORDER.length === 10 && FAMILY_ORDER[8] === "sops" && FAMILY_ORDER[9] === "design-system",
    "FAMILY_ORDER defines all 10 canonical strict artifact families",
  );
  assert(
    !fakeWorkspace.readFiles.some((p) => p.includes("/archive/")),
    "initial tree load reads zero files inside archive directories",
  );
  assert(
    !fakeWorkspace.listedDirs.some((p) => p.includes("/archive")),
    "initial tree load does not list collapsed archive directories",
  );
  assert(
    tree.changeCompletion?.[".strict-spec-driven/changes/active-change"] !== undefined,
    "active change directory receives taskCompletion badge from tasks.yaml",
  );

  // Lazy expand of roadmap/archive must still read ZERO archived file contents
  const readsBeforeExpand = fakeWorkspace.readFiles.length;
  const expandedRoadmapArchive = await expandTreeGroup(fakeWorkspace.port, ".strict-spec-driven/roadmap/archive");
  assert(expandedRoadmapArchive.ok, "expandTreeGroup succeeds on roadmap/archive");
  assertEqual(
    fakeWorkspace.readFiles.length,
    readsBeforeExpand,
    "expanding archive reads zero archived file contents (filename labels only)",
  );

  // Truncation marker on capped archive directory
  const expandedCappedArchive = await expandTreeGroup(fakeWorkspace.port, ".strict-spec-driven/changes/archive");
  assert(
    expandedCappedArchive.ok
      && expandedCappedArchive.truncated
      && expandedCappedArchive.children.some((c) => c.kind === "truncation"),
    "truncated directory listing appends explicit truncation marker node",
  );

  // Opening archived roadmap milestone resolves its owned archived planned changes on demand
  const archivedMilestoneDoc = await loadDocumentForViewer(
    fakeWorkspace.port,
    ".strict-spec-driven/roadmap/archive/milestones/old-m.yaml",
  );
  assert(
    archivedMilestoneDoc.ok
      && archivedMilestoneDoc.archivedOwned?.length === 1
      && archivedMilestoneDoc.archivedOwned[0].id === "old-pc"
      && archivedMilestoneDoc.archivedOwned[0].status === "complete",
    "loadDocumentForViewer resolves owned archived planned changes for an archived milestone",
  );

  // Bounded concurrency helper proves exact in-flight ceiling and output order
  let inFlight = 0;
  let peakInFlight = 0;
  const releases: Array<() => void> = [];
  const boundedPromise = mapBounded([10, 20, 30, 40, 50], 2, async (value) => {
    inFlight += 1;
    peakInFlight = Math.max(peakInFlight, inFlight);
    await new Promise<void>((resolve) => {
      releases.push(resolve);
    });
    inFlight -= 1;
    return value * 2;
  });
  await new Promise((r) => setTimeout(r, 10));
  assertEqual(peakInFlight, 2, "mapBounded parks exactly at configured concurrency cap (2)");
  while (releases.length > 0 || peakInFlight > 0) {
    const fn = releases.shift();
    if (fn) {
      fn();
      await new Promise((r) => setTimeout(r, 5));
    } else {
      break;
    }
  }
  assertEqual(await boundedPromise, [20, 40, 60, 80, 100], "mapBounded preserves exact input order");

  // -------------------------------------------------------------------------
  // 5. YAML 1.2 CORE_SCHEMA & located parse errors
  const coreParsed = parseStrictYaml("created: 2026-12-02\nflag: yes\nstatus: draft\n");
  assert(
    coreParsed.ok
      && typeof (coreParsed.data as Record<string, unknown>).created === "string"
      && (coreParsed.data as Record<string, unknown>).flag === "yes",
    "parseStrictYaml uses YAML 1.2 CORE_SCHEMA preserving dates and yes/no as literal strings",
  );

  const badYaml = "schema: v1\nbroken: [unterminated\n";
  const badParsed = parseStrictYaml(badYaml);
  assert(
    !badParsed.ok && badParsed.error.kind === "parse" && badParsed.error.line >= 2 && badParsed.error.column >= 1 && badParsed.error.raw === badYaml,
    "malformed YAML produces located 1-based parse error with raw text",
  );

  // -------------------------------------------------------------------------
  // 6. All registered examples/strict-spec-driven/ render via dedicated views + extra fields + click paths
  const exampleFiles = readdirSync(EXAMPLES_ROOT)
    .filter((name) => name.endsWith(".yaml") && name !== "schema-registry.yaml")
    .sort();
  assert(exampleFiles.length >= 20, `found registered strict examples (count=${exampleFiles.length})`);

  const exampleTestDoc = createTestDocument();
  const seenDedicatedRenderers = new Set<string>();
  for (const filename of exampleFiles) {
    const raw = readFileSync(path.join(EXAMPLES_ROOT, filename), "utf8");
    const parsed = parseStrictYaml(raw);
    assert(parsed.ok, `registered example parses cleanly: ${filename}`);
    if (!parsed.ok) continue;

    // Add an unrecognized extra top-level block to verify additional-fields append on every dedicated renderer
    const withExtra = {
      ...(parsed.data as Record<string, unknown>),
      custom_future_section: { note: "must-stay-visible" },
    };
    const rendered = renderDedicatedOrGeneric(
      {
        doc: exampleTestDoc,
        locale: "en",
        path: `.strict-spec-driven/${filename}`,
        archived: false,
        documents: tree.documents,
        onNavigate: () => {},
      },
      withExtra,
      parsed.artifactType,
    ) as TestElement;

    const rendererTag = rendered.attrs["data-renderer"];
    assert(
      rendererTag !== undefined && rendererTag !== "generic",
      `registered example ${filename} (${parsed.artifactType}) uses dedicated renderer (got ${String(rendererTag)})`,
    );
    seenDedicatedRenderers.add(String(rendererTag));
    const fullText = collectText(rendered);
    assert(
      fullText.includes("Additional fields") && fullText.includes("custom_future_section") && fullText.includes("must-stay-visible"),
      `dedicated renderer for ${filename} appends unrecognized top-level fields under Additional fields`,
    );
  }
  assert(seenDedicatedRenderers.size >= 20, `covered ${seenDedicatedRenderers.size} distinct dedicated renderers across examples/strict-spec-driven/`);

  // Evidence records one digest; a record from an earlier CLI still shows the fields it carries.
  const renderEvidenceText = (extraFingerprint: Record<string, unknown>, extraRun: Record<string, unknown>): string => collectText(
    renderDedicatedOrGeneric(
      {
        doc: exampleTestDoc,
        locale: "en",
        path: ".strict-spec-driven/changes/demo/evidence.yaml",
        archived: false,
        documents: tree.documents,
        onNavigate: () => {},
      },
      {
        artifact_type: "change_evidence",
        change: "demo",
        project_regression: { command: "npm test", exit_status: 0, fingerprint: { digest: "sha256:abc", ...extraFingerprint }, ...extraRun },
      },
      "change_evidence",
    ) as TestElement,
  );
  const currentEvidence = renderEvidenceText({}, {});
  const earlierEvidence = renderEvidenceText({ method: "git-worktree", excludes: ["DESIGN.md"] }, { tree_changed_during_run: true });
  assert(
    currentEvidence.includes("Digest:") && currentEvidence.includes("sha256:abc") && !currentEvidence.includes("Tree changed during the run"),
    "evidence recorded with a digest alone labels it as the digest",
  );
  assert(
    ["git-worktree:", "sha256:abc", "DESIGN.md", "Tree changed during the run"].every((text) => earlierEvidence.includes(text)),
    "evidence recorded by an earlier CLI still shows its method, excluded paths, and changed-tree warning",
  );

  // Unknown artifact_type falls back to generic structured view
  const genericEl = renderDedicatedOrGeneric(
    {
      doc: exampleTestDoc,
      locale: "en",
      path: ".strict-spec-driven/custom.yaml",
      archived: false,
      documents: {},
      onNavigate: () => {},
    },
    { artifact_type: "custom_unrecognized", title: "Hello", nested: { deep: { key: "val" } }, items: ["one", "two"] },
    "custom_unrecognized",
  ) as TestElement;
  assertEqual(genericEl.attrs["data-renderer"], "generic", "unrecognized artifact_type falls back to generic renderer");
  assert(collectText(genericEl).includes("Hello") && collectText(genericEl).includes("val"), "generic renderer displays header and nested fields");

  // Interactive click paths: roadmap owned/depends_on, scene coverage -> anchored spec, unresolved/waived/uncovered
  const navigated: Array<{ path: string; anchor?: string }> = [];
  const navDocs: Record<string, DocumentRecord> = {
    ".strict-spec-driven/roadmap/milestones/m1.yaml": {
      path: ".strict-spec-driven/roadmap/milestones/m1.yaml",
      family: "roadmap",
      label: "M1",
      artifactType: "roadmap_milestone",
      known: true,
      milestoneId: "m1",
      milestoneOrder: 100,
      archived: false,
    },
    ".strict-spec-driven/roadmap/planned-changes/pc-a.yaml": {
      path: ".strict-spec-driven/roadmap/planned-changes/pc-a.yaml",
      family: "roadmap",
      label: "pc-a",
      artifactType: "planned_change",
      known: true,
      plannedChangeId: "pc-a",
      plannedChangeMilestone: "m1",
      status: "planned",
      archived: false,
    },
    ".strict-spec-driven/specs/auth/login.yaml": {
      path: ".strict-spec-driven/specs/auth/login.yaml",
      family: "specs",
      label: "Auth Login",
      artifactType: "main_spec",
      known: true,
      specId: "auth-login",
      requirementIds: ["req-1"],
      archived: false,
    },
  };

  const pcRendered = renderDedicatedOrGeneric(
    {
      doc: exampleTestDoc,
      locale: "en",
      path: ".strict-spec-driven/roadmap/planned-changes/pc-b.yaml",
      archived: false,
      documents: navDocs,
      onNavigate: (p, a) => navigated.push({ path: p, anchor: a }),
    },
    {
      artifact_type: "planned_change",
      planned_change: { id: "pc-b", milestone: "m1" },
      status: "planned",
      summary: "Depends on pc-a and missing-pc",
      depends_on: ["pc-a", "missing-pc"],
    },
    "planned_change",
  ) as TestElement;
  const pcDepBtn = findElements(pcRendered, (el) => el.tag === "button" && el.attrs["data-nav-target"] === ".strict-spec-driven/roadmap/planned-changes/pc-a.yaml")[0];
  assert(pcDepBtn !== undefined, "planned_change renders clickable button for resolvable depends_on");
  pcDepBtn?.listeners.click?.[0]?.({});
  assertEqual(navigated[0], { path: ".strict-spec-driven/roadmap/planned-changes/pc-a.yaml", anchor: undefined }, "clicking depends_on invokes onNavigate with target path");
  assert(
    findElements(pcRendered, (el) => el.attrs["data-unresolved"] === "true").length === 1,
    "missing depends_on renders visible unresolved marker",
  );

  const sceneRendered = renderDedicatedOrGeneric(
    {
      doc: exampleTestDoc,
      locale: "en",
      path: ".strict-spec-driven/scenes/auth/sign-in.yaml",
      archived: false,
      documents: navDocs,
      onNavigate: (p, a) => navigated.push({ path: p, anchor: a }),
    },
    {
      artifact_type: "scene",
      scene: { id: "sign-in", title: "Sign In" },
      area: "auth",
      status: "active",
      actors: [{ name: "user", role: "Signs in" }],
      preconditions: ["Account exists"],
      main_flow: {
        covered: { action: "Submit credentials", covered_by: [{ spec_id: "auth-login", requirement_id: "req-1" }, { spec_id: "auth-login", requirement_id: "missing-req" }] },
        waived: { action: "See branding", no_coverage_reason: "Pure cosmetic text" },
        uncovered: { action: "Unlinked step" },
      },
    },
    "scene",
  ) as TestElement;
  const expectedAnchor = requirementAnchor("auth-login", "req-1");
  const covBtn = findElements(sceneRendered, (el) => el.tag === "button" && el.attrs["data-nav-anchor"] === expectedAnchor)[0];
  assert(covBtn !== undefined, "scene step renders clickable coverage link with requirement anchor");
  covBtn?.listeners.click?.[0]?.({});
  assertEqual(
    navigated[1],
    { path: ".strict-spec-driven/specs/auth/login.yaml", anchor: expectedAnchor },
    "clicking scene coverage link navigates to spec anchored at requirement id",
  );
  assert(findElements(sceneRendered, (el) => el.attrs["data-step-waived"] === "true").length === 1, "waived scene step shows waived marker");
  assert(findElements(sceneRendered, (el) => el.attrs["data-step-uncovered"] === "true").length === 1, "uncovered scene step is visibly flagged");
  assert(findElements(sceneRendered, (el) => el.attrs["data-unresolved"] === "true").length === 1, "scene reference to absent requirement shows unresolved marker");

  const specRendered = renderDedicatedOrGeneric(
    {
      doc: exampleTestDoc,
      locale: "en",
      path: ".strict-spec-driven/specs/auth/login.yaml",
      archived: false,
      documents: navDocs,
      activeAnchor: expectedAnchor,
      onNavigate: () => {},
    },
    {
      artifact_type: "main_spec",
      spec: { id: "auth-login", title: "Auth Login" },
      requirements: {
        "req-1": { strength: "MUST", statement: "Authenticate user", scenarios: { ok: [{ GIVEN: "valid" }, { WHEN: "submit" }, { THEN: "allowed" }] } },
      },
    },
    "main_spec",
  ) as TestElement;
  assert(
    findElements(specRendered, (el) => el.attrs.id === expectedAnchor && el.attrs["data-anchored"] === "true").length === 1,
    "main_spec sets stable requirement anchor id and highlights activeAnchor",
  );

  // Source YAML view & Parse/Read error views
  const srcView = renderSourceView(exampleTestDoc, "# comment\nkey: value\n", 2) as TestElement;
  assert(findElements(srcView, (el) => el.attrs["data-error-line"] === "true").length === 1, "renderSourceView highlights error line");
  assert(findElements(srcView, (el) => el.attrs.class === "ss-tok-key").length >= 1, "renderSourceView emits highlighted YAML key tokens");

  if (!badParsed.ok) {
    const parseErrEl = renderParseErrorView(exampleTestDoc, badParsed.error, "zh") as TestElement;
    const errText = collectText(parseErrEl);
    assert(errText.includes("YAML 解析错误") && errText.includes("broken: [unterminated"), "renderParseErrorView renders localized error and raw text");
  }
  const readErrEl = renderReadErrorView(exampleTestDoc, { kind: "read", code: "symlink-refused", message: "blocked" }, "en") as TestElement;
  assert(collectText(readErrEl).includes("symlink-refused"), "renderReadErrorView renders error code");

  // -------------------------------------------------------------------------
  // 7. Tree flattening, keyboard/pointer navigation, collapse/re-expand, ancestor reveal
  const collapsed = new Set<string>([".strict-spec-driven/config"]);
  const rowsWithCollapsedConfig = flattenTreeRows(tree, collapsed);
  assert(
    !rowsWithCollapsedConfig.some((r) => r.path === ".strict-spec-driven/config.yaml"),
    "collapsing single-file config family hides its document",
  );
  const configFamilyRow = rowsWithCollapsedConfig.find((r) => r.id === ".strict-spec-driven/config")!;
  assertEqual(clickOutcomeFor(configFamilyRow), { focusId: ".strict-spec-driven/config", activation: "expand" }, "clicking collapsed single-file family re-expands it");
  collapsed.delete(".strict-spec-driven/config");
  const rowsExpanded = flattenTreeRows(tree, collapsed);
  assert(
    rowsExpanded.some((r) => r.path === ".strict-spec-driven/config.yaml"),
    "re-expanding single-file family lists config.yaml again",
  );
  assertEqual(keyOutcomeFor(rowsExpanded, rowsExpanded[0].id, "ArrowDown"), { focusId: rowsExpanded[1].id }, "ArrowDown moves focus to next visible row");
  assertEqual(keyOutcomeFor(rowsExpanded, rowsExpanded[1].id, "ArrowUp"), { focusId: rowsExpanded[0].id }, "ArrowUp moves focus to previous visible row");
  assertEqual(keyOutcomeFor(rowsExpanded, rowsExpanded[1].id, "Enter"), { activation: "open" }, "Enter on document row opens it");

  // Ancestor reveal detects unloaded archive group, then locates target after attaching children
  const preLocate = locateTargetAncestors(tree.families, ".strict-spec-driven/roadmap/archive/milestones/old-m.yaml");
  assertEqual(preLocate.unloadedGroupPath, ".strict-spec-driven/roadmap/archive", "locateTargetAncestors identifies unloaded archive group");
  if (expandedRoadmapArchive.ok) {
    const updatedTree: TreeState = {
      ...tree,
      families: attachGroupChildren(tree.families, ".strict-spec-driven/roadmap/archive", expandedRoadmapArchive.children, expandedRoadmapArchive.truncated),
    };
    const postLocate = locateTargetAncestors(updatedTree.families, ".strict-spec-driven/roadmap/archive/milestones/old-m.yaml");
    assert(postLocate.found && postLocate.ancestorIds.includes(".strict-spec-driven/roadmap/archive"), "after lazy expand, locateTargetAncestors finds target and its ancestor groups");
  }

  // -------------------------------------------------------------------------
  // 8. Bilingual locale catalog parity
  assertEqual(
    Object.keys(zh).sort(),
    Object.keys(en).sort(),
    "zh and en locale catalogs define the exact same set of keys",
  );
  assert(
    Object.values(zh).every((v) => v.trim().length > 0) && Object.values(en).every((v) => v.trim().length > 0),
    "every zh and en locale entry is non-empty",
  );
  assertEqual(translate("zh", "panel.doc.parseError.location", { line: 4, column: 9 }), "第 4 行，第 9 列", "zh parameter interpolation works");
  assertEqual(translate("en", "panel.doc.parseError.location", { line: 4, column: 9 }), "Line 4, column 9", "en parameter interpolation works");

  // Host-context theme & locale sync (initial and changed host context)
  assertEqual(resolveHostLocale({ locale: "zh-CN" }, "en-US"), "zh", "resolveHostLocale selects zh from zh-CN host context");
  assertEqual(resolveHostLocale({ locale: "en-US" }, "zh-CN"), "en", "resolveHostLocale switches to en when host context changes");
  assertEqual(resolveHostLocale(undefined, "zh-TW"), "zh", "resolveHostLocale falls back to navigator language when host locale is absent");

  const darkTheme = resolveHostTheme({
    theme: "dark",
    styles: { variables: { "--color-background-primary": "#111215", "--color-text-info": "#77bbff" } },
  });
  assertEqual(darkTheme.theme, "dark", "resolveHostTheme resolves dark theme");
  assert(
    darkTheme.variables.some(([k, v]) => k === "--ss-bg" && v === "#111215")
      && darkTheme.variables.some(([k, v]) => k === "--ss-accent" && v === "#77bbff"),
    "resolveHostTheme maps host CSS variables onto panel tokens",
  );
  const lightTheme = resolveHostTheme({ theme: "light" });
  assertEqual(lightTheme.theme, "light", "resolveHostTheme resolves light theme fallback");
  assert(
    lightTheme.variables.some(([k, v]) => k === "--ss-bg" && v === "#ffffff"),
    "resolveHostTheme applies light fallback background when host variables are omitted",
  );

  // -------------------------------------------------------------------------
  // 9. MCP Server tools unit checks (visibility, surface meta, rootError, view reporting)
  const deps: ServerDeps = {
    config: { workspaceRoot: undefined },
    processCwd: "/fake/workspace",
    readPanelHtml: async () => "<!doctype html><html></html>",
    workflowExistsAt: async (r) => path.resolve(r) === path.resolve("/fake/workspace"),
    createFsPort: () => fakeWorkspace.port,
    now: () => "2026-12-02T00:00:00.000Z",
  };
  const viewerState = createViewerState();
  const tools = buildTools(deps, viewerState);
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  assertEqual(byName.get("expand_group")?.visibility, ["app"], "expand_group is app-only");
  assertEqual(byName.get("report_view")?.visibility, ["app"], "report_view is app-only");
  assertEqual(byName.get("release_view")?.visibility, ["app"], "release_view is app-only");
  assertEqual(byName.get("open_viewer")?.opensPanel, true, "open_viewer declares opensPanel for ZCode tools/list _meta.ui");
  assertEqual(byName.get("show_in_viewer")?.opensPanel, true, "show_in_viewer declares opensPanel for ZCode tools/list _meta.ui");

  const showOutcome = await byName.get("show_in_viewer")!.run({
    path: ".strict-spec-driven/config.yaml",
    note: "Check rules",
  });
  assertEqual(showOutcome.uiSurface, SURFACE_ID, "show_in_viewer targets strict-spec-viewer surface");
  await byName.get("report_view")!.run({
    viewId: "v1",
    root: "/fake/workspace",
    path: ".strict-spec-driven/config.yaml",
    artifactType: "workflow_config",
    viewMode: "structured",
    ackTargetSeq: (showOutcome.result as { seq: number }).seq,
  });
  const gotView = await byName.get("get_view")!.run({});
  assert(
    gotView.result.hasPanel === true && gotView.result.path === ".strict-spec-driven/config.yaml" && gotView.result.pendingTarget === undefined,
    "report_view records panel view and clears acknowledged pendingTarget",
  );

  // -------------------------------------------------------------------------
  // 10. Manifest, local marketplace, companion skill, byte-identical bundle, and stdio JSON-RPC smoke
  const manifest = JSON.parse(readFileSync(path.join(PLUGIN_ROOT, ".zcode-plugin", "plugin.json"), "utf8")) as Record<string, unknown>;
  const pkg = JSON.parse(readFileSync(path.join(PLUGIN_ROOT, "package.json"), "utf8")) as Record<string, unknown>;
  const marketplace = JSON.parse(readFileSync(path.join(ROOT, "plugins", "marketplace.json"), "utf8")) as {
    name: string;
    plugins: Array<{ name: string; source: string; version: string; displayName_i18n?: Record<string, string> }>;
  };

  assertEqual(manifest.name, PLUGIN_ID, "plugin.json name matches zcode-strict-spec");
  assertEqual(pkg.name, PLUGIN_ID, "package.json name matches plugin.json name");
  assertEqual(manifest.version, pkg.version, "plugin.json version matches package.json version");
  assertEqual(manifest.version, PLUGIN_VERSION, "plugin.json version matches server PLUGIN_VERSION");
  const surfaces = (manifest.ui as { surfaces: Array<{ id: string; resourceUri: string; server: string }> }).surfaces;
  assertEqual(surfaces[0].id, SURFACE_ID, "plugin.json declares strict-spec-viewer UI surface");
  assertEqual(surfaces[0].resourceUri, PANEL_URI, "plugin.json resourceUri matches ui://zcode-strict-spec/panel.html");
  assertEqual(surfaces[0].server, PLUGIN_ID, "plugin.json UI surface binds to zcode-strict-spec MCP server");
  const slots = manifest.slots as {
    "nav.primary"?: Array<{
      id: string;
      target: { surface?: string };
      title?: Record<string, string>;
      icon?: string;
    }>;
  } | undefined;
  const navPrimary = slots?.["nav.primary"];
  assert(
    Array.isArray(navPrimary)
      && navPrimary.length === 1
      && navPrimary[0].id === SURFACE_ID
      && navPrimary[0].target?.surface === SURFACE_ID
      && Boolean(navPrimary[0].title?.["zh-CN"])
      && Boolean(navPrimary[0].title?.["en-US"])
      && navPrimary[0].icon === "file-text",
    "plugin.json declares static nav.primary slot bound to strict-spec-viewer surface",
  );
  const userConfig = manifest.userConfig as Record<string, { default?: unknown }> | undefined;
  const manifestText = readFileSync(path.join(PLUGIN_ROOT, ".zcode-plugin", "plugin.json"), "utf8");
  for (const match of manifestText.matchAll(/\$\{user_config\.([A-Za-z0-9_]+)\}/gu)) {
    const key = match[1];
    assert(
      userConfig?.[key] !== undefined && userConfig[key].default !== undefined,
      `plugin.json userConfig.${key} declares a default so ZCode does not reject unconfigured MCP startup`,
    );
  }

  const skillDirs = readdirSync(path.join(PLUGIN_ROOT, "skills"), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name);
  assertEqual(skillDirs, ["strict-spec-viewer"], "zcode-strict-spec ships only companion skill strict-spec-viewer (no bundled workflow skills)");
  assert(existsSync(path.join(PLUGIN_ROOT, "skills", "strict-spec-viewer", "SKILL.md")), "strict-spec-viewer/SKILL.md exists");

  const marketEntry = marketplace.plugins.find((entry) => entry.name === PLUGIN_ID);
  assert(
    marketEntry !== undefined
      && marketEntry.source === "./zcode-strict-spec"
      && marketEntry.version === manifest.version
      && Boolean(marketEntry.displayName_i18n?.["zh-CN"]),
    "plugins/marketplace.json entry matches plugin manifest identity, relative source, version, and zh-CN displayName",
  );

  // Byte-identical tracked dist/ check via pure planBuildOutputs()
  const planned = await planBuildOutputs(PLUGIN_ROOT);
  const trackedDistFiles = readdirSync(path.join(PLUGIN_ROOT, "dist")).sort();
  assertEqual(
    trackedDistFiles,
    planned.map((o) => o.path).sort(),
    "tracked dist/ carries exactly the planned outputs (server.js and panel.html)",
  );
  for (const output of planned) {
    const onDisk = readFileSync(path.join(PLUGIN_ROOT, "dist", output.path), "utf8").replace(/\r\n/gu, "\n");
    assert(onDisk === output.text, `tracked dist/${output.path} is byte-identical to fresh planBuildOutputs()`);
  }
  const panelHtml = planned.find((o) => o.path === "panel.html")!.text;
  assert(
    panelHtml.startsWith("<!doctype html>")
      && panelHtml.includes("<script>")
      && !/<script[^>]+src=/iu.test(panelHtml)
      && !/<link[^>]+href=["']https?:/iu.test(panelHtml),
    "dist/panel.html is self-contained with zero external script or stylesheet URLs",
  );

  // Live stdio JSON-RPC smoke check against built dist/server.js under real Node.js (via isolated test harness runner)
  const smoke = runCommand("node", [path.join(PLUGIN_ROOT, "scripts", "server-smoke.mjs")], {
    cwd: ROOT,
  });
  assert(
    smoke.status === 0 && smoke.stdout.includes("zcode-strict-spec smoke PASS"),
    `stdio JSON-RPC smoke check passed (${smoke.stderr.trim() || smoke.stdout.trim()})`,
  );
}
