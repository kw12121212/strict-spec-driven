/**
 * Runtime stand-in for the pinned line's UI primitives, installed for the
 * component suite through bun's mock.module before any plugin client module
 * loads. The 0.3.0-rc.1 line ships its React components only as the browser
 * `/client` ModuleLoader bundle — the package root resolves under Node to the
 * host-entry stub that exports nothing but `apply` — so a test run cannot
 * import the real components. The stand-ins mirror the DOM contract the suite
 * asserts: the disclosure row's leading toggle button stops propagation and
 * fires onToggle once, `open` gates the children, the tag carries its tone,
 * and the button atom passes native attributes through. Types still come from
 * the real package — only the runtime module is replaced, the same
 * scripted-fake treatment the model's remote ports get.
 */
import { mock } from "bun:test";
import { createElement, memo, type MouseEvent, type ReactNode } from "react";

/** The disclosure row's stand-in: the same header and gating shape. */
const DisclosureRow = memo(function DisclosureRow(props: {
  readonly icon: ReactNode;
  readonly title: string;
  readonly open: boolean;
  readonly expandable: boolean;
  readonly onToggle: () => void;
  readonly keepContentWhenOpen?: boolean;
  readonly collapsedContent?: ReactNode;
  readonly headerAccessory?: ReactNode;
  readonly children?: ReactNode;
  readonly className?: string;
}): ReactNode {
  const toggleFromLeading = (event: MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    props.onToggle();
  };
  return createElement(
    "div",
    { className: props.className, "data-open": props.open || undefined },
    createElement(
      "div",
      { "data-disclosure-header": "" },
      createElement(
        "div",
        { "data-disclosure-row": "" },
        props.expandable
          ? createElement(
            "button",
            { type: "button", "aria-label": props.title, "aria-expanded": props.open, onClick: toggleFromLeading },
            props.icon,
          )
          : createElement("span", undefined, props.icon),
        createElement(
          "span",
          undefined,
          props.title,
          (props.keepContentWhenOpen || !props.open) && props.collapsedContent,
        ),
      ),
      props.headerAccessory,
    ),
    props.open ? props.children : null,
  );
});

/** The file-type icon's stand-in: one inert glyph slot. */
function FileTypeIcon(props: {
  readonly path?: string;
  readonly kind?: string;
  readonly size?: number;
}): ReactNode {
  return createElement("span", { "data-file-type": props.kind ?? "classified", "aria-hidden": true });
}

/** The tag's stand-in: the tone the assertions read. */
function Tag(props: {
  readonly tone?: string;
  readonly className?: string;
  readonly children?: ReactNode;
}): ReactNode {
  return createElement("span", { className: props.className, "data-tone": props.tone ?? "outline" }, props.children);
}

/** The button atom's stand-in: native attributes pass through unchanged. */
function Button(props: {
  readonly variant?: string;
  readonly size?: string;
  readonly icon?: ReactNode;
  readonly className?: string;
  readonly children?: ReactNode;
  readonly onClick?: () => void;
  readonly disabled?: boolean;
  readonly [native: string]: unknown;
}): ReactNode {
  const { variant: _variant, size: _size, icon, className: _className, children, ...rest } = props;
  return createElement("button", { type: "button", ...rest }, icon != null && createElement("span", undefined, icon), children);
}

mock.module("@deepseek-ai/dsh-client-ui-primitives", () => ({
  DisclosureRow,
  FileTypeIcon,
  Tag,
  Button,
}));
