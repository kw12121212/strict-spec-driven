import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import path from "path";
import { parseYamlDocument } from "./yaml.js";

/**
 * Requirement citations connect a test to the main-spec requirement it demonstrates. The citation
 * lives in the test source, so deleting the test deletes the citation, and verify reads it, so it
 * is never write-only bookkeeping. This module is the single owner of the token grammar, the file
 * scan, and the requirement universe, shared by the verify gate and the read-only citation-status
 * report so the two cannot disagree.
 */

const STRICT_WORKFLOW_DIR = ".strict-spec-driven";
const CONFIG_PATH = `${STRICT_WORKFLOW_DIR}/config.yaml`;
/** Vendored, version-control, and build-output directories a citation scan never descends into. */
const SKIPPED_DIRECTORIES = new Set(["node_modules", ".git", "dist"]);

/**
 * Diagnostic sources only implementation can satisfy: the citing tests are written after proposal
 * handoff, so ready filters exactly these while verify keeps reporting them.
 */
export const REQUIREMENT_CITATION_DIAGNOSTIC_SOURCES: readonly string[] = [
  "requirement_citation_missing",
  "requirement_citation_dangling",
];

/** Why a glob cannot name repository test sources, or undefined when it can. */
export function describeInvalidCitationGlob(glob: string): string | undefined {
  if (glob.trim().length === 0) return "a citation test glob must not be empty";
  if (path.isAbsolute(glob) || /^[A-Za-z]:[\\/]/.test(glob)) return `citation test glob '${glob}' must be repository-relative, not absolute`;
  if (glob.split(/[\\/]/).includes("..")) return `citation test glob '${glob}' must not leave the repository through '..'`;
  return undefined;
}

/** Matches one citation token: [req:<spec-id>#<requirement-id>]. */
const CITATION_PATTERN = /\[req:([A-Za-z0-9][A-Za-z0-9._-]*)#([A-Za-z0-9][A-Za-z0-9._-]*)\]/g;

export type RequirementCitation = {
  file: string;
  line: number;
  specId: string;
  requirementId: string;
};

export type CitationDiagnostic = {
  source: string;
  artifactPath: string;
  fieldPath: string;
  message: string;
  expected?: string;
  actual?: string;
  line?: number;
};

type DeltaOperations = Partial<Record<"ADDED" | "MODIFIED" | "REMOVED", Record<string, unknown>>>;

type DeltaSpecFile = {
  artifactPath: string;
  targetSpec: string;
  operations: DeltaOperations;
};

type MainSpecRecord = {
  specId: string;
  artifactPath: string;
  requirementIds: string[];
  requirements: Record<string, unknown>;
};

export function citationToken(specId: string, requirementId: string): string {
  return `[req:${specId}#${requirementId}]`;
}

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

/** Locale-independent ordering, so reported lists are identical on every machine. */
function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function toPosix(relativePath: string): string {
  return relativePath.split(path.sep).join("/");
}

/** The workflow config as a mapping, or undefined when it is absent or unreadable. */
export function readWorkflowConfig(rootDir: string): Record<string, unknown> | undefined {
  const configPath = path.join(rootDir, CONFIG_PATH);
  if (!existsSync(configPath)) return undefined;
  try {
    return asRecord(parseYamlDocument<unknown>(readFileSync(configPath, "utf8"), { source: CONFIG_PATH }));
  } catch {
    return undefined;
  }
}

/** The configured test source globs, or undefined when the config declares none. */
export function readCitationTestGlobs(rootDir: string): string[] | undefined {
  const globs = asRecord(readWorkflowConfig(rootDir)?.requirement_citations)?.test_globs;
  if (!Array.isArray(globs)) return undefined;
  const values = globs.filter((entry): entry is string => typeof entry === "string" && entry.length > 0);
  return values.length > 0 ? values : undefined;
}

function globToRegExp(glob: string): RegExp {
  let pattern = "";
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index] as string;
    if (char === "*") {
      if (glob[index + 1] === "*") {
        const followedBySlash = glob[index + 2] === "/";
        pattern += followedBySlash ? "(?:.*/)?" : ".*";
        index += followedBySlash ? 2 : 1;
      } else {
        pattern += "[^/]*";
      }
    } else if (char === "?") {
      pattern += "[^/]";
    } else {
      pattern += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${pattern}$`);
}

/** The leading directory segments of a glob that contain no wildcard, so the walk can start there. */
function staticPrefix(glob: string): string {
  const segments = glob.split("/");
  const fixed: string[] = [];
  for (const segment of segments.slice(0, -1)) {
    if (/[*?]/.test(segment)) break;
    fixed.push(segment);
  }
  return fixed.join("/");
}

function walkFiles(rootDir: string, startRelative: string, visit: (relativePath: string) => void): void {
  const start = path.join(rootDir, startRelative);
  if (!existsSync(start) || !statSync(start).isDirectory()) return;
  const stack = [start];
  while (stack.length > 0) {
    const directory = stack.pop() as string;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(entry.name)) stack.push(fullPath);
      } else if (entry.isFile()) {
        visit(toPosix(path.relative(rootDir, fullPath)));
      }
    }
  }
}

/** Repository-relative files matched by any glob, sorted and de-duplicated. */
export function listCitationSourceFiles(rootDir: string, globs: readonly string[]): string[] {
  const matched = new Set<string>();
  for (const glob of globs) {
    const normalized = glob.replace(/^\.\//, "");
    const matcher = globToRegExp(normalized);
    walkFiles(rootDir, staticPrefix(normalized), (relativePath) => {
      if (matcher.test(relativePath)) matched.add(relativePath);
    });
  }
  return [...matched].sort(compareText);
}

export function extractCitations(file: string, content: string): RequirementCitation[] {
  const citations: RequirementCitation[] = [];
  const lines = content.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    for (const match of (lines[index] as string).matchAll(CITATION_PATTERN)) {
      citations.push({ file, line: index + 1, specId: match[1] as string, requirementId: match[2] as string });
    }
  }
  return citations;
}

export function scanRequirementCitations(rootDir: string, globs: readonly string[]): {
  files: string[];
  citations: RequirementCitation[];
} {
  const files = listCitationSourceFiles(rootDir, globs);
  const citations = files.flatMap((file) => extractCitations(file, readFileSync(path.join(rootDir, file), "utf8")));
  return { files, citations };
}

function listYamlFiles(directory: string): string[] {
  if (!existsSync(directory) || !statSync(directory).isDirectory()) return [];
  const results: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) results.push(...listYamlFiles(fullPath));
    else if (entry.isFile() && /\.ya?ml$/.test(entry.name)) results.push(fullPath);
  }
  return results.sort(compareText);
}

export function readMainSpecRequirements(rootDir: string): MainSpecRecord[] {
  const records: MainSpecRecord[] = [];
  for (const specPath of listYamlFiles(path.join(rootDir, STRICT_WORKFLOW_DIR, "specs"))) {
    if (path.basename(specPath) === "INDEX.yaml") continue;
    const artifactPath = toPosix(path.relative(rootDir, specPath));
    let artifact: Record<string, unknown> | undefined;
    try {
      artifact = asRecord(parseYamlDocument<unknown>(readFileSync(specPath, "utf8"), { source: artifactPath }));
    } catch {
      continue;
    }
    if (artifact?.artifact_type !== "main_spec") continue;
    const specId = asRecord(artifact.spec)?.id;
    if (typeof specId !== "string" || specId.length === 0) continue;
    const requirements = asRecord(artifact.requirements) ?? {};
    records.push({ specId, artifactPath, requirementIds: Object.keys(requirements), requirements });
  }
  return records.sort((left, right) => compareText(left.specId, right.specId));
}

export function readDeltaSpecs(rootDir: string, changeName: string): DeltaSpecFile[] {
  const deltas: DeltaSpecFile[] = [];
  const specsDir = path.join(rootDir, STRICT_WORKFLOW_DIR, "changes", changeName, "specs");
  for (const deltaPath of listYamlFiles(specsDir)) {
    const artifactPath = toPosix(path.relative(rootDir, deltaPath));
    let artifact: Record<string, unknown> | undefined;
    try {
      artifact = asRecord(parseYamlDocument<unknown>(readFileSync(deltaPath, "utf8"), { source: artifactPath }));
    } catch {
      continue;
    }
    const targetSpec = artifact?.target_spec;
    if (typeof targetSpec !== "string" || targetSpec.length === 0) continue;
    const operations = asRecord(artifact?.operations) ?? {};
    const normalized: DeltaOperations = {};
    for (const operation of ["ADDED", "MODIFIED", "REMOVED"] as const) {
      const entries = asRecord(operations[operation]);
      if (entries) normalized[operation] = entries;
    }
    deltas.push({ artifactPath, targetSpec, operations: normalized });
  }
  return deltas;
}

function listActiveChanges(rootDir: string): string[] {
  const changesDir = path.join(rootDir, STRICT_WORKFLOW_DIR, "changes");
  if (!existsSync(changesDir) || !statSync(changesDir).isDirectory()) return [];
  return readdirSync(changesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== "archive")
    .map((entry) => entry.name)
    .sort(compareText);
}

/**
 * Every requirement a citation may name: the main specs as archive would leave them after the
 * change under check (its ADDED requirements added, its REMOVED requirements removed), plus the
 * requirements any other active change ADDs, so one active change never reports another change's
 * fresh citation as dangling.
 */
export function buildRequirementUniverse(rootDir: string, changeName?: string): Map<string, Set<string>> {
  const universe = new Map<string, Set<string>>();
  const entry = (specId: string): Set<string> => {
    let ids = universe.get(specId);
    if (!ids) {
      ids = new Set<string>();
      universe.set(specId, ids);
    }
    return ids;
  };
  for (const spec of readMainSpecRequirements(rootDir)) {
    for (const requirementId of spec.requirementIds) entry(spec.specId).add(requirementId);
  }
  for (const activeChange of listActiveChanges(rootDir)) {
    if (activeChange === changeName) continue;
    for (const delta of readDeltaSpecs(rootDir, activeChange)) {
      for (const requirementId of Object.keys(delta.operations.ADDED ?? {})) entry(delta.targetSpec).add(requirementId);
    }
  }
  if (changeName !== undefined) {
    const ownDeltas = readDeltaSpecs(rootDir, changeName);
    for (const delta of ownDeltas) {
      for (const requirementId of Object.keys(delta.operations.ADDED ?? {})) entry(delta.targetSpec).add(requirementId);
    }
    for (const delta of ownDeltas) {
      for (const requirementId of Object.keys(delta.operations.REMOVED ?? {})) universe.get(delta.targetSpec)?.delete(requirementId);
    }
  }
  return universe;
}

export function findDanglingCitations(
  citations: readonly RequirementCitation[],
  universe: ReadonlyMap<string, ReadonlySet<string>>,
): RequirementCitation[] {
  return citations.filter((citation) => !universe.get(citation.specId)?.has(citation.requirementId));
}

function citedKeys(citations: readonly RequirementCitation[]): Set<string> {
  return new Set(citations.map((citation) => `${citation.specId}#${citation.requirementId}`));
}

/** The blocking citation diagnostics verify reports for one change; none when citations are not configured. */
export function collectCitationDiagnostics(rootDir: string, changeName: string): CitationDiagnostic[] {
  const diagnostics: CitationDiagnostic[] = [];
  const gated: { delta: DeltaSpecFile; operation: "ADDED" | "MODIFIED"; requirementId: string }[] = [];
  for (const delta of readDeltaSpecs(rootDir, changeName)) {
    for (const operation of ["ADDED", "MODIFIED"] as const) {
      for (const [requirementId, body] of Object.entries(delta.operations[operation] ?? {})) {
        if (asRecord(body)?.strength === "MUST") gated.push({ delta, operation, requirementId });
      }
    }
  }

  // Citation gating is opt-in: it is triggered by the presence of configured test globs, never by
  // the presence of a spec, so a project that has not configured citations observes no new
  // diagnostic and upgrading the CLI is not a breaking change.
  const globs = readCitationTestGlobs(rootDir);
  if (!globs) return diagnostics;

  const { citations } = scanRequirementCitations(rootDir, globs);
  const cited = citedKeys(citations);
  for (const { delta, operation, requirementId } of gated) {
    if (cited.has(`${delta.targetSpec}#${requirementId}`)) continue;
    const token = citationToken(delta.targetSpec, requirementId);
    diagnostics.push({
      source: "requirement_citation_missing",
      artifactPath: delta.artifactPath,
      fieldPath: `$.operations.${operation}.${requirementId}`,
      message:
        `MUST requirement '${requirementId}' of spec '${delta.targetSpec}' is cited by no file matched by requirement_citations.test_globs; `
        + `add the token ${token} to the test that demonstrates it, then rerun 'strict-spec-cli verify ${changeName}'`,
      expected: `a scanned test source containing ${token}`,
      actual: `no citation in ${globs.join(", ")}`,
    });
  }

  for (const citation of findDanglingCitations(citations, buildRequirementUniverse(rootDir, changeName))) {
    const token = citationToken(citation.specId, citation.requirementId);
    diagnostics.push({
      source: "requirement_citation_dangling",
      artifactPath: citation.file,
      fieldPath: "$",
      line: citation.line,
      message:
        `${citation.file}:${citation.line} cites ${token}, which names no requirement once this change is archived; `
        + `retarget the citation to an existing requirement or remove it, then rerun 'strict-spec-cli verify ${changeName}'`,
      expected: "a citation naming an existing requirement",
      actual: token,
    });
  }
  return diagnostics;
}

export type CitationStatusSpec = {
  specId: string;
  artifactPath: string;
  requirementCount: number;
  citedCount: number;
  uncited: string[];
};

export type CitationStatusResult = {
  valid: true;
  configured: boolean;
  testGlobs: string[];
  scannedFileCount: number;
  totals: { requirements: number; cited: number; uncited: number };
  specs: CitationStatusSpec[];
  danglingCitations: RequirementCitation[];
  diagnostics: never[];
};

/** The read-only coverage report. It never gates; an unknown --spec id is the only error. */
export function getCitationStatus(rootDir: string, options: { specId?: string } = {}): CitationStatusResult {
  const mainSpecs = readMainSpecRequirements(rootDir);
  const selected = options.specId === undefined ? mainSpecs : mainSpecs.filter((spec) => spec.specId === options.specId);
  if (options.specId !== undefined && selected.length === 0) {
    throw new Error(
      `unknown spec id '${options.specId}'; recorded spec ids: ${mainSpecs.map((spec) => spec.specId).join(", ") || "(none)"}`,
    );
  }

  const globs = readCitationTestGlobs(rootDir) ?? [];
  const { files, citations } = globs.length > 0 ? scanRequirementCitations(rootDir, globs) : { files: [], citations: [] };
  const cited = citedKeys(citations);
  const specs = selected.map((spec): CitationStatusSpec => {
    const uncited = spec.requirementIds.filter((requirementId) => !cited.has(`${spec.specId}#${requirementId}`)).sort(compareText);
    return {
      specId: spec.specId,
      artifactPath: spec.artifactPath,
      requirementCount: spec.requirementIds.length,
      citedCount: spec.requirementIds.length - uncited.length,
      uncited,
    };
  });
  const dangling = findDanglingCitations(citations, buildRequirementUniverse(rootDir))
    .filter((citation) => options.specId === undefined || citation.specId === options.specId);
  const requirements = specs.reduce((sum, spec) => sum + spec.requirementCount, 0);
  const citedTotal = specs.reduce((sum, spec) => sum + spec.citedCount, 0);

  return {
    valid: true,
    configured: globs.length > 0,
    testGlobs: globs,
    scannedFileCount: files.length,
    totals: { requirements, cited: citedTotal, uncited: requirements - citedTotal },
    specs,
    danglingCitations: dangling,
    diagnostics: [],
  };
}
