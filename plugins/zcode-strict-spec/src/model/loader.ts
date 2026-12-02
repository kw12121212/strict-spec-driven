/**
 * Strict YAML document loader using YAML 1.2 CORE_SCHEMA.
 *
 * Keeps declared timestamps, booleans, and strings faithful to the YAML 1.2
 * core schema, always returns raw text for source toggle, and locates parse
 * errors by 1-based line and column alongside the raw source.
 */
import { CORE_SCHEMA, load } from "js-yaml";
import { declaredArtifactType } from "./classifier.ts";
import type { ReadOnlyFsPort } from "./fsPort.ts";
import type { DocumentLoadResult, LocatedParseError, ReadError } from "./nodes.ts";

function toLocatedParseError(error: unknown, raw: string): LocatedParseError {
  const mark = (error as { mark?: { line?: unknown; column?: unknown } | null } | null)?.mark;
  const line = typeof mark?.line === "number" && mark.line >= 0 ? mark.line + 1 : 1;
  const column = typeof mark?.column === "number" && mark.column >= 0 ? mark.column + 1 : 1;
  const message = error instanceof Error ? error.message : String(error);
  return { kind: "parse", message, line, column, raw };
}

export type YamlParseResult =
  | { readonly ok: true; readonly data: unknown; readonly raw: string; readonly artifactType?: string }
  | { readonly ok: false; readonly error: LocatedParseError };

export function parseStrictYaml(raw: string): YamlParseResult {
  try {
    const data = load(raw, { schema: CORE_SCHEMA });
    return { ok: true, data, raw, artifactType: declaredArtifactType(data) };
  } catch (error) {
    return { ok: false, error: toLocatedParseError(error, raw) };
  }
}

export async function loadDocument(port: ReadOnlyFsPort, relativePath: string): Promise<DocumentLoadResult> {
  const read = await port.readText(relativePath);
  if (!read.ok) {
    const error: ReadError = { kind: "read", code: read.code, ...(read.message !== undefined ? { message: read.message } : {}) };
    return { ok: false, path: relativePath, error };
  }
  const parsed = parseStrictYaml(read.text);
  if (!parsed.ok) {
    return { ok: false, path: relativePath, error: parsed.error };
  }
  return {
    ok: true,
    path: relativePath,
    data: parsed.data,
    raw: parsed.raw,
    artifactType: parsed.artifactType,
  };
}
