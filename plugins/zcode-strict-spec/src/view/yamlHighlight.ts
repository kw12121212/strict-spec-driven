/**
 * Zero-dependency YAML syntax tokenizer for the read-only Source view toggle.
 * Produces plain-text spans with token kinds so the panel renders via textContent only.
 */

export type YamlTokenKind = "plain" | "comment" | "key" | "structure" | "scalar" | "anchor";

export interface YamlToken {
  readonly kind: YamlTokenKind;
  readonly text: string;
}

export interface YamlHighlightedLine {
  readonly lineNumber: number;
  readonly tokens: readonly YamlToken[];
}

export function highlightYamlLine(line: string, lineNumber: number): YamlHighlightedLine {
  const tokens: YamlToken[] = [];
  if (line.length === 0) {
    return { lineNumber, tokens: [{ kind: "plain", text: "" }] };
  }
  const trimmedStart = line.trimStart();
  const indentLen = line.length - trimmedStart.length;
  if (indentLen > 0) {
    tokens.push({ kind: "plain", text: line.slice(0, indentLen) });
  }
  if (trimmedStart.startsWith("#")) {
    tokens.push({ kind: "comment", text: trimmedStart });
    return { lineNumber, tokens };
  }
  if (trimmedStart === "---" || trimmedStart === "...") {
    tokens.push({ kind: "structure", text: trimmedStart });
    return { lineNumber, tokens };
  }

  let rest = trimmedStart;
  if (rest.startsWith("- ") || rest === "-") {
    tokens.push({ kind: "structure", text: rest.startsWith("- ") ? "- " : "-" });
    rest = rest.startsWith("- ") ? rest.slice(2) : "";
  }

  const keyMatch = /^([^:#\s][^:#]*?)(\s*:\s*)(.*)$/u.exec(rest);
  if (keyMatch !== null && !rest.startsWith("'") && !rest.startsWith('"')) {
    tokens.push({ kind: "key", text: keyMatch[1] });
    tokens.push({ kind: "structure", text: keyMatch[2] });
    const valuePart = keyMatch[3];
    if (valuePart.length > 0) {
      pushValueTokens(valuePart, tokens);
    }
    return { lineNumber, tokens };
  }

  if (rest.length > 0) {
    pushValueTokens(rest, tokens);
  }
  return { lineNumber, tokens };
}

function pushValueTokens(value: string, tokens: YamlToken[]): void {
  const commentIndex = findInlineComment(value);
  const body = commentIndex === -1 ? value : value.slice(0, commentIndex);
  const comment = commentIndex === -1 ? "" : value.slice(commentIndex);
  if (body.length > 0) {
    if (body.startsWith("&") || body.startsWith("*")) {
      tokens.push({ kind: "anchor", text: body });
    } else if (body === "|" || body === ">" || body === "|-" || body === ">-" || body === "{}" || body === "[]") {
      tokens.push({ kind: "structure", text: body });
    } else {
      tokens.push({ kind: "scalar", text: body });
    }
  }
  if (comment.length > 0) {
    tokens.push({ kind: "comment", text: comment });
  }
}

function findInlineComment(text: string): number {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle && text[i - 1] !== "\\") {
      inDouble = !inDouble;
    } else if (ch === "#" && !inSingle && !inDouble && (i === 0 || text[i - 1] === " " || text[i - 1] === "\t")) {
      return i;
    }
  }
  return -1;
}

export function highlightYaml(raw: string): readonly YamlHighlightedLine[] {
  const lines = raw.replace(/\r\n/gu, "\n").split("\n");
  return lines.map((line, index) => highlightYamlLine(line, index + 1));
}
