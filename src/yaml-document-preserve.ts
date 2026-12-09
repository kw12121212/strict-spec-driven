/**
 * Comment-preserving serialization for repository-owned assets whose text carries guidance a reader
 * relies on — comments, blank lines, folded scalars — that a plain js-yaml dump would discard.
 *
 * The edited value is already decided and validated elsewhere; this module only decides how to
 * write it, in up to three passes:
 *
 * 1. Structural splice: a key or sequence item added to, or removed from, a block collection is
 *    expressed as a line-level insertion or deletion, so every untouched line keeps its bytes.
 * 2. Scalar rewrite: a changed scalar has only its own source token rewritten.
 * 3. Document fallback: anything the first two cannot express is written through a yaml-package
 *    Document moved toward the new value node by node, keeping comments on unchanged nodes but
 *    re-rendering scalar styles.
 *
 * Every result is accepted only when js-yaml reads it back as exactly the new value, so this module
 * can change formatting but never data.
 */
import { isDeepStrictEqual } from "node:util";
import {
  Composer,
  CST,
  isMap,
  isScalar,
  isSeq,
  Parser,
  parseDocument,
  visit,
  type Document,
  type Node,
  type Pair,
  type DocumentOptions,
  type ParseOptions,
  type Scalar,
  type SchemaOptions,
} from "yaml";
import { parseYamlDocument, stringifyYamlDocument } from "./yaml.js";

/**
 * js-yaml reads timestamps and merge keys by default; the yaml package must agree to compare. The
 * duplicate-key check is quadratic per mapping and redundant here, because js-yaml has already
 * refused any text with a duplicate key before this module sees it.
 */
const YAML_OPTIONS: ParseOptions & DocumentOptions & SchemaOptions = { customTags: ["timestamp"], merge: true, uniqueKeys: false };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date);
}

function isCollectionValue(value: unknown): boolean {
  return Array.isArray(value) || isPlainObject(value);
}

/** A mapping key as js-yaml names it: the string form of any scalar key, so `200:` and `true:` match. */
function scalarKey(pair: Pair): string | undefined {
  if (!isScalar(pair.key) || typeof pair.key.value === "symbol") return undefined;
  return String(pair.key.value);
}

function isMergePair(pair: Pair): boolean {
  return isScalar(pair.key) && typeof pair.key.value === "symbol";
}

/**
 * The mapping's own pairs by key, plus the keys it holds only through `<<` merges; undefined for a
 * collection or alias key, which no rewrite here can address.
 */
function mapEntries(node: { items: Pair[] }): { own: Map<string, Pair>; hasMerge: boolean } | undefined {
  const own = new Map<string, Pair>();
  let hasMerge = false;
  for (const pair of node.items) {
    if (isMergePair(pair)) {
      hasMerge = true;
      continue;
    }
    const key = scalarKey(pair);
    if (key === undefined) return undefined;
    own.set(key, pair);
  }
  return { own, hasMerge };
}

function readsBackAs(text: string, nextValue: unknown): boolean {
  try {
    return isDeepStrictEqual(parseYamlDocument<unknown>(text), nextValue);
  } catch {
    return false;
  }
}

function parseSingleDocument(text: string): Document | undefined {
  try {
    const docs = Array.from(new Composer(YAML_OPTIONS).compose(new Parser().parse(text)));
    if (docs.length !== 1 || docs[0].errors.length > 0) return undefined;
    return docs[0];
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------------------------
// Pass 1: structural splice

/** A line-range replacement; `order` keeps insertions at one line in the order they were planned. */
type LineEdit = { start: number; end: number; lines: string[]; order: number };

class SourceLines {
  readonly lines: string[];
  private readonly starts: number[] = [];

  constructor(text: string) {
    this.lines = text.split("\n");
    let offset = 0;
    for (const line of this.lines) {
      this.starts.push(offset);
      offset += line.length + 1;
    }
  }

  lineOf(offset: number): number {
    let low = 0;
    let high = this.starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (this.starts[mid] <= offset) low = mid;
      else high = mid - 1;
    }
    return low;
  }

  columnOf(offset: number): number {
    return offset - this.starts[this.lineOf(offset)];
  }

  indent(line: number): number {
    const text = this.lines[line];
    return text.length - text.trimStart().length;
  }

  isBlank(line: number): boolean {
    return this.lines[line].trim().length === 0;
  }

  isComment(line: number): boolean {
    return this.lines[line].trimStart().startsWith("#");
  }

  /**
   * The lines an entry starting at `line` occupies: its first line, then every following line that
   * is blank or indented deeper than `column` — plus, for a mapping pair holding a compact block
   * sequence, the `- ` items written at the key's own column. Trailing blank lines are excluded so
   * the separation after an entry stays where it is.
   */
  entryEnd(line: number, column: number, compactSequence: boolean): number {
    let end = line + 1;
    while (end < this.lines.length) {
      if (this.isBlank(end) || this.indent(end) > column) {
        end += 1;
        continue;
      }
      if (compactSequence && this.indent(end) === column && /^-(\s|$)/.test(this.lines[end].trimStart())) {
        end += 1;
        continue;
      }
      break;
    }
    while (end > line + 1 && this.isBlank(end - 1)) end -= 1;
    return end;
  }

  /**
   * The first line of the comment block written directly above `line` at the same column. A block
   * reaching the top of the file is the file's header, not the entry's, and stays.
   */
  leadingCommentStart(line: number, column: number): number {
    let start = line;
    while (start > 0 && !this.isBlank(start - 1) && this.isComment(start - 1) && this.indent(start - 1) === column) start -= 1;
    return start === 0 ? line : start;
  }
}

/** Inserted text is rendered by js-yaml, the reader it must round-trip through. */
function renderLines(value: unknown, column: number): string[] {
  const pad = " ".repeat(column);
  return stringifyYamlDocument(value).replace(/\n$/, "").split("\n").map((line) => (line.length > 0 ? pad + line : line));
}

function nodeStart(node: unknown): number | undefined {
  const range = (node as { range?: [number, number, number] } | null)?.range;
  return range ? range[0] : undefined;
}

type Anchor = { line: number; column: number };

/**
 * The line and column of a block sequence item's own `- ` indicator, or undefined for any other
 * layout — including the first item of a compact nested sequence (`- - a`), whose line belongs to
 * the outer item.
 */
function sequenceItemAnchor(source: SourceLines, item: unknown): Anchor | undefined {
  const start = nodeStart(item);
  if (start === undefined) return undefined;
  const line = source.lineOf(start);
  const prefix = source.lines[line].slice(0, source.columnOf(start));
  const indicator = /-\s+$/.exec(prefix);
  if (!indicator || indicator.index !== source.indent(line)) return undefined;
  return { line, column: indicator.index };
}

/**
 * The line and column of a mapping key. A key sharing its line with sequence indicators (the first
 * key of `- name: a`) is anchored at its own column and marked, because its line also opens the
 * enclosing sequence item and so cannot be removed on its own.
 */
function pairAnchor(source: SourceLines, pair: Pair): (Anchor & { opensItem: boolean }) | undefined {
  const start = nodeStart(pair.key);
  if (start === undefined) return undefined;
  const line = source.lineOf(start);
  const column = source.columnOf(start);
  if (column === source.indent(line)) return { line, column, opensItem: false };
  return /^\s*(-\s+)+$/.test(source.lines[line].slice(0, column)) ? { line, column, opensItem: true } : undefined;
}

function isEmptyFlowCollection(node: unknown): boolean {
  return (isMap(node) || isSeq(node)) && node.flow === true && node.items.length === 0;
}

function plan(source: SourceLines, node: unknown, current: unknown, next: unknown, edits: LineEdit[]): boolean {
  if (isDeepStrictEqual(current, next)) return true;
  const push = (edit: Omit<LineEdit, "order">) => edits.push({ ...edit, order: edits.length });
  if (isMap(node) && isPlainObject(current) && isPlainObject(next)) {
    const entries = mapEntries(node);
    if (!entries) return false;
    const added = Object.keys(next).filter((key) => !Object.hasOwn(current, key));
    const removedKeys = Object.keys(current).filter((key) => !Object.hasOwn(next, key));
    // A key held only through a merge can be neither removed nor rewritten in place.
    for (const key of Object.keys(current)) {
      if (!entries.own.has(key) && (!Object.hasOwn(next, key) || !isDeepStrictEqual(current[key], next[key]))) return false;
    }
    if ((added.length > 0 || removedKeys.length > 0) && node.flow) return false;
    const pairs = node.items;
    const anchors = pairs.map((pair) => pairAnchor(source, pair));
    const ends = pairs.map((pair, index) =>
      anchors[index] ? source.entryEnd(anchors[index]!.line, anchors[index]!.column, isSeq(pair.value)) : -1);
    for (const [key, pair] of entries.own) {
      if (!Object.hasOwn(next, key)) continue;
      // An empty `{}` or `[]` on its key's own line that gains entries is rewritten as a block.
      const index = pairs.indexOf(pair);
      const anchor = anchors[index];
      if (anchor && !anchor.opensItem && isEmptyFlowCollection(pair.value) && isCollectionValue(next[key])
        && ends[index] === anchor.line + 1) {
        push({ start: anchor.line, end: anchor.line + 1, lines: renderLines({ [key]: next[key] }, anchor.column) });
        continue;
      }
      // A value no line edit can express is rewritten whole, keeping every other entry's lines.
      const mark = edits.length;
      if (!plan(source, pair.value, current[key], next[key], edits)) {
        edits.length = mark;
        if (!anchor || anchor.opensItem) return false;
        push({ start: anchor.line, end: ends[index], lines: renderLines({ [key]: next[key] }, anchor.column) });
      }
    }
    if (added.length === 0 && removedKeys.length === 0) return true;
    if (anchors.length === 0 || anchors.some((anchor) => anchor === undefined)) return false;
    for (const key of removedKeys) {
      const index = pairs.indexOf(entries.own.get(key)!);
      const anchor = anchors[index]!;
      if (anchor.opensItem) return false;
      push({ start: source.leadingCommentStart(anchor.line, anchor.column), end: ends[index], lines: [] });
    }
    if (added.length > 0) {
      const column = anchors[0]!.column;
      const lines = added.flatMap((key) => renderLines({ [key]: next[key] }, column));
      push({ start: ends[ends.length - 1], end: ends[ends.length - 1], lines });
    }
    return true;
  }
  if (isSeq(node) && Array.isArray(current) && Array.isArray(next)) {
    const items = node.items;
    if (items.length !== current.length) return false;
    if (next.length >= current.length) {
      for (let index = 0; index < current.length; index += 1) {
        const mark = edits.length;
        if (plan(source, items[index], current[index], next[index], edits)) continue;
        // An item no line edit can express is rewritten whole, keeping its siblings' lines.
        edits.length = mark;
        const anchor = sequenceItemAnchor(source, items[index]);
        if (!anchor) return false;
        push({
          start: anchor.line,
          end: source.entryEnd(anchor.line, anchor.column, false),
          lines: renderLines([next[index]], anchor.column),
        });
      }
      if (next.length === current.length) return true;
      if (node.flow || items.length === 0) return false;
      const last = sequenceItemAnchor(source, items[items.length - 1]);
      if (!last) return false;
      const end = source.entryEnd(last.line, last.column, false);
      push({ start: end, end, lines: renderLines(next.slice(current.length), last.column) });
      return true;
    }
    // Fewer items: the survivors must be the current items in order, unchanged.
    if (node.flow) return false;
    const removedIndexes: number[] = [];
    let cursor = 0;
    current.forEach((item, index) => {
      if (cursor < next.length && isDeepStrictEqual(item, next[cursor])) cursor += 1;
      else removedIndexes.push(index);
    });
    if (cursor !== next.length) return false;
    for (const index of removedIndexes) {
      const anchor = sequenceItemAnchor(source, items[index]);
      if (!anchor) return false;
      push({
        start: source.leadingCommentStart(anchor.line, anchor.column),
        end: source.entryEnd(anchor.line, anchor.column, false),
        lines: [],
      });
    }
    return true;
  }
  // Scalar-to-scalar changes are left to the scalar rewrite; a change of shape is not expressible.
  return isScalar(node) && !isCollectionValue(current) && !isCollectionValue(next);
}

/**
 * The text with every key or item added to or removed from a block collection spliced in or out at
 * line granularity, or undefined when the difference includes anything else structural.
 */
function spliceStructure(text: string, nextValue: unknown): string | undefined {
  const doc = parseSingleDocument(text);
  if (!doc) return undefined;
  let current: unknown;
  try {
    current = parseYamlDocument<unknown>(text);
  } catch {
    return undefined;
  }
  const source = new SourceLines(text);
  const edits: LineEdit[] = [];
  if (!plan(source, doc.contents, current, nextValue, edits)) return undefined;
  if (edits.length === 0) return text;
  // Apply from the bottom up so earlier line numbers stay valid; an insertion at a deleted span's
  // end sorts first and is untouched by the deletion that follows. Insertions at one line are
  // applied last-planned first, so an inner collection's new entry lands above an outer one's.
  edits.sort((left, right) => right.start - left.start || right.end - left.end || right.order - left.order);
  const lines = [...source.lines];
  for (const edit of edits) lines.splice(edit.start, edit.end - edit.start, ...edit.lines);
  return lines.join("\n");
}

// ---------------------------------------------------------------------------------------------
// Pass 2: scalar rewrite

/** Where a scalar sits, which decides how its replacement must be written to read back. */
type ScalarContext = "value" | "item" | "flow";
type ScalarChange = { node: Scalar; value: unknown; context: ScalarContext };

/**
 * The scalar nodes whose values differ between `current` (the text as js-yaml reads it) and
 * `value`, or false when the two differ in shape (a key or item added or removed, or a scalar
 * replaced by a collection), which a scalar-only rewrite cannot express. A node whose value is
 * unchanged is never touched, whatever it is — an alias, a merge, or a scalar the two YAML readers
 * resolve differently.
 */
function scalarChanges(node: unknown, current: unknown, value: unknown, context: ScalarContext, changes: ScalarChange[]): boolean {
  if (isDeepStrictEqual(current, value)) return true;
  if (isMap(node) && isPlainObject(current) && isPlainObject(value)) {
    const entries = mapEntries(node);
    if (!entries) return false;
    const keys = Object.keys(current);
    if (keys.length !== Object.keys(value).length || keys.some((key) => !Object.hasOwn(value, key))) return false;
    const childContext: ScalarContext = node.flow ? "flow" : "value";
    return keys.every((key) => {
      const pair = entries.own.get(key);
      if (!pair) return isDeepStrictEqual(current[key], value[key]);
      return scalarChanges(pair.value, current[key], value[key], childContext, changes);
    });
  }
  if (isSeq(node) && Array.isArray(current) && Array.isArray(value)) {
    if (node.items.length !== current.length || current.length !== value.length) return false;
    const childContext: ScalarContext = node.flow ? "flow" : "item";
    return node.items.every((item, index) => scalarChanges(item, current[index], value[index], childContext, changes));
  }
  if (isScalar(node) && !isCollectionValue(current) && !isCollectionValue(value)) {
    changes.push({ node, value, context });
    return true;
  }
  return false;
}

/**
 * Whether a string written as a plain scalar in this position would read back as something else —
 * a number, a boolean, a mapping because it holds `: `, a comment because it holds ` #`, or, inside
 * a flow collection, several entries because it holds a comma — and so must be written quoted.
 */
function plainWouldMisread(value: string, context: ScalarContext): boolean {
  if (value.length === 0 || value.includes("\n") || value !== value.trim()) return true;
  const probe = { value: [`k: ${value}\n`, { k: value }], item: [`- ${value}\n`, [value]], flow: [`k: [${value}]\n`, { k: [value] }] }[context];
  try {
    return !isDeepStrictEqual(parseYamlDocument<unknown>(probe[0] as string), probe[1]);
  } catch {
    return true;
  }
}

/**
 * Rewrites only the source tokens of changed scalars, so every other byte — comments, folding,
 * blank lines, key order — is left exactly as it was. A changed scalar keeps its original style,
 * except that a plain one whose new string would read back differently is written double-quoted,
 * and a quoted one now holding a number, boolean, or null is written plain.
 */
function rewriteScalarsInPlace(currentText: string, nextValue: unknown): string | undefined {
  let current: unknown;
  try {
    current = parseYamlDocument<unknown>(currentText);
  } catch {
    return undefined;
  }
  const tokens = Array.from(new Parser().parse(currentText));
  const docs = Array.from(new Composer({ ...YAML_OPTIONS, keepSourceTokens: true }).compose(tokens));
  if (docs.length !== 1 || docs[0].errors.length > 0) return undefined;
  const changes: ScalarChange[] = [];
  if (!scalarChanges(docs[0].contents, current, nextValue, "value", changes)) return undefined;
  if (changes.length === 0) return currentText;
  for (const change of changes) {
    const token = change.node.srcToken;
    if (!token) return undefined;
    const isString = typeof change.value === "string";
    const quoted = change.node.type === "QUOTE_DOUBLE" || change.node.type === "QUOTE_SINGLE";
    const type = isString && change.node.type === "PLAIN" && plainWouldMisread(change.value as string, change.context)
      ? "QUOTE_DOUBLE" as const
      : !isString && quoted
        ? "PLAIN" as const
        : undefined;
    // Block-context content is indented one level past its key or `- ` indicator.
    CST.setScalarValue(token, change.value === null ? "null" : String(change.value), {
      afterKey: change.context !== "flow",
      ...(type ? { type } : {}),
    });
  }
  return tokens.map((token) => CST.stringify(token)).join("");
}

// ---------------------------------------------------------------------------------------------
// Pass 3: document fallback

/** A new node for `value`, with every string the yaml package would write ambiguously quoted. */
function createNode(doc: Document, value: unknown): Node {
  const node = doc.createNode(value) as Node;
  visit(node, {
    Scalar(_, scalar) {
      if (typeof scalar.value === "string" && plainWouldMisread(scalar.value, "value")) scalar.type = "QUOTE_DOUBLE";
    },
  });
  return node;
}

function sync(doc: Document, node: unknown, current: unknown, value: unknown): unknown {
  if (isDeepStrictEqual(current, value) && node !== null && node !== undefined) return node;
  if (isPlainObject(value) && isMap(node)) {
    const entries = mapEntries(node);
    if (!entries || entries.hasMerge) return createNode(doc, value);
    const currentMap = isPlainObject(current) ? current : {};
    for (const [key, pair] of entries.own) {
      if (!Object.hasOwn(value, key)) node.items.splice(node.items.indexOf(pair), 1);
    }
    for (const [key, child] of Object.entries(value)) {
      const pair = entries.own.get(key);
      if (pair) pair.value = sync(doc, pair.value, currentMap[key], child) as Node;
      else node.items.push(doc.createPair(key, createNode(doc, child)));
    }
    // An empty `{}` that gains entries is written in block style like its neighbours.
    if (entries.own.size === 0 && node.items.length > 0) node.flow = false;
    return node;
  }
  if (Array.isArray(value) && isSeq(node)) {
    const currentItems = Array.isArray(current) ? current : [];
    const wasEmpty = node.items.length === 0;
    node.items.splice(value.length);
    value.forEach((child, index) => {
      if (index < node.items.length) node.items[index] = sync(doc, node.items[index], currentItems[index], child) as Node;
      else node.items.push(createNode(doc, child));
    });
    if (wasEmpty && node.items.length > 0) node.flow = false;
    return node;
  }
  if (isScalar(node) && !isCollectionValue(value)) {
    node.value = value;
    if (typeof value === "string" && node.type === "PLAIN" && plainWouldMisread(value, "value")) node.type = "QUOTE_DOUBLE";
    return node;
  }
  return createNode(doc, value);
}

function documentFallback(currentText: string, nextValue: unknown): string | undefined {
  let doc: Document;
  try {
    doc = parseDocument(currentText, YAML_OPTIONS);
  } catch {
    return undefined;
  }
  if (doc.errors.length > 0) return undefined;
  let current: unknown;
  try {
    current = parseYamlDocument<unknown>(currentText);
  } catch {
    return undefined;
  }
  doc.contents = sync(doc, doc.contents, current, nextValue) as Document["contents"];
  try {
    return doc.toString({ lineWidth: 0 });
  } catch {
    return undefined;
  }
}

/**
 * The text of `currentText` rewritten to hold `nextValue`, keeping every untouched line where the
 * edit is a scalar change or a key or item added or removed, and the comments of every unchanged
 * node otherwise; undefined when the current text is not one parseable document or no rewrite
 * reads back as exactly `nextValue`. Line endings follow the current text.
 */
export function preserveDocumentText(currentText: string, nextValue: unknown): string | undefined {
  const crlf = currentText.includes("\r\n");
  const text = crlf ? currentText.replace(/\r\n/g, "\n") : currentText;
  const restore = (value: string) => (crlf ? value.replace(/\n/g, "\r\n") : value);
  const accept = (candidate: string | undefined) => {
    if (candidate === undefined) return undefined;
    const restored = restore(candidate);
    return readsBackAs(restored, nextValue) ? restored : undefined;
  };
  const spliced = spliceStructure(text, nextValue);
  if (spliced !== undefined) {
    const result = accept(rewriteScalarsInPlace(spliced, nextValue));
    if (result !== undefined) return result;
  }
  return accept(documentFallback(text, nextValue));
}
