/**
 * Shared record-field readers and known-keys partition helper for all dedicated renderers.
 *
 * Guarantees that every unrecognized top-level field on a dedicated artifact
 * renders through the exact same generic blocks model as the generic view.
 */
import { documentParts } from "./documentParts.ts";
import type { DocumentBlock } from "./documentParts.ts";

export interface HeaderFact {
  readonly key: string;
  readonly text: string;
}

export interface DedicatedView<B> {
  readonly header: readonly HeaderFact[];
  readonly body: B;
  readonly additional: readonly DocumentBlock[];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringField(record: unknown, key: string): string | undefined {
  if (typeof record === "object" && record !== null && key in record) {
    const value = (record as Record<string, unknown>)[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return value;
    }
  }
  return undefined;
}

export function soleValue(record: unknown, key: string): unknown {
  if (typeof record === "object" && record !== null && key in record) {
    return (record as Record<string, unknown>)[key];
  }
  return undefined;
}

export function stringEntries(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
}

export function scalarText(value: unknown): string | undefined {
  if (typeof value === "string") {
    return value.trim().length > 0 ? value : undefined;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return undefined;
}

export function scalarField(record: unknown, key: string): string | undefined {
  if (typeof record === "object" && record !== null && key in record) {
    return scalarText((record as Record<string, unknown>)[key]);
  }
  return undefined;
}

export function partitionDocument(
  data: unknown,
  knownKeys: ReadonlySet<string>,
): { header: HeaderFact[]; additional: DocumentBlock[] } {
  const parts = documentParts(data);
  return {
    header: [...parts.header],
    additional: parts.blocks.filter((block) => !knownKeys.has(block.title)),
  };
}
