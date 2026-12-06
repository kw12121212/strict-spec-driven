/**
 * Generic structured YAML presentation mapper (DOM-free).
 *
 * Top-level scalar fields form the header; multiline scalars become wrapped
 * paragraphs; top-level mappings become titled sections; sequences become lists;
 * nested structures below top level render as collapsible blocks.
 */

export interface ScalarPart {
  readonly kind: "scalar";
  readonly text: string;
  readonly multiline: boolean;
}

export interface DocumentField {
  readonly key: string;
  readonly value: DocumentPart;
}

export type DocumentPart =
  | ScalarPart
  | { readonly kind: "mapping"; readonly fields: readonly DocumentField[] }
  | { readonly kind: "sequence"; readonly items: readonly DocumentPart[] };

export type DocumentBlock =
  | { readonly kind: "section"; readonly title: string; readonly fields: readonly DocumentField[] }
  | { readonly kind: "list"; readonly title: string; readonly items: readonly DocumentPart[] }
  | { readonly kind: "paragraph"; readonly title: string; readonly text: string };

export interface DocumentParts {
  readonly header: readonly { readonly key: string; readonly text: string }[];
  readonly blocks: readonly DocumentBlock[];
}

function scalarPart(value: unknown): ScalarPart {
  if (typeof value === "string") {
    return { kind: "scalar", text: value, multiline: value.includes("\n") };
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return { kind: "scalar", text: String(value), multiline: false };
  }
  return { kind: "scalar", text: value === null ? "null" : String(value), multiline: false };
}

function isMapping(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function partFor(value: unknown): DocumentPart {
  if (Array.isArray(value)) {
    return { kind: "sequence", items: value.map(partFor) };
  }
  if (isMapping(value)) {
    return {
      kind: "mapping",
      fields: Object.entries(value).map(([key, entry]) => ({ key, value: partFor(entry) })),
    };
  }
  return scalarPart(value);
}

export function documentParts(data: unknown): DocumentParts {
  if (!isMapping(data)) {
    return { header: [], blocks: [] };
  }
  const header: { key: string; text: string }[] = [];
  const blocks: DocumentBlock[] = [];
  for (const [key, value] of Object.entries(data)) {
    if (isMapping(value)) {
      blocks.push({
        kind: "section",
        title: key,
        fields: Object.entries(value).map(([fieldKey, fieldValue]) => ({ key: fieldKey, value: partFor(fieldValue) })),
      });
      continue;
    }
    if (Array.isArray(value)) {
      blocks.push({ kind: "list", title: key, items: value.map(partFor) });
      continue;
    }
    const scalar = scalarPart(value);
    if (scalar.multiline) {
      blocks.push({ kind: "paragraph", title: key, text: scalar.text });
      continue;
    }
    header.push({ key, text: scalar.text });
  }
  return { header, blocks };
}
