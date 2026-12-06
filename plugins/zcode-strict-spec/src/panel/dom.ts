/**
 * Minimal plain-text-only DOM builder that works identically with the browser
 * `document` and a lightweight virtual document in Bun unit tests.
 *
 * Workspace text is ALWAYS inserted through `createTextNode` / `textContent` —
 * never `innerHTML`, eliminating HTML injection by construction.
 */

export interface DomLikeNode {
  textContent: string | null;
}

export interface DomLikeElement extends DomLikeNode {
  setAttribute(name: string, value: string): void;
  appendChild(child: DomLikeNode): DomLikeNode;
  addEventListener(type: string, listener: (event: unknown) => void): void;
  style?: { setProperty(name: string, value: string): void };
}

export interface DomLikeDocument {
  createElement(tag: string): DomLikeElement;
  createTextNode(text: string): DomLikeNode;
}

export type DomChild = DomLikeNode | string | number | null | undefined | false;

export type DomAttrs = Readonly<Record<string, string | boolean | undefined>>;

export function createEl(
  doc: DomLikeDocument,
  tag: string,
  attrs?: DomAttrs,
  ...children: DomChild[]
): DomLikeElement {
  const node = doc.createElement(tag);
  if (attrs !== undefined) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === false) {
        continue;
      }
      node.setAttribute(key, value === true ? "" : value);
    }
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) {
      continue;
    }
    if (typeof child === "string" || typeof child === "number") {
      node.appendChild(doc.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

export function createButton(
  doc: DomLikeDocument,
  label: string,
  onClick: () => void,
  attrs?: DomAttrs,
): DomLikeElement {
  const btn = createEl(doc, "button", { type: "button", class: "ss-btn", ...attrs }, label);
  btn.addEventListener("click", (event) => {
    if (typeof event === "object" && event !== null && "stopPropagation" in event && typeof (event as { stopPropagation?: unknown }).stopPropagation === "function") {
      (event as { stopPropagation: () => void }).stopPropagation();
    }
    onClick();
  });
  return btn;
}
