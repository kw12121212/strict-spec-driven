/**
 * Pure host-context theme and locale resolvers for the ZCode MCP Apps panel.
 *
 * Extracted from panel.ts so host dark/light theme variable mapping and zh/en
 * locale resolution (including host context updates) are unit-testable without
 * a browser DOM or live ZCode host.
 */
import type { LocaleCode } from "./locales.ts";

export interface HostContextLike {
  readonly locale?: unknown;
  readonly theme?: unknown;
  readonly styles?: {
    readonly variables?: Readonly<Record<string, string>>;
  };
}

export interface ResolvedHostTheme {
  readonly theme: "dark" | "light";
  readonly variables: readonly (readonly [string, string])[];
}

export function resolveHostLocale(
  hostContext: HostContextLike | undefined,
  fallbackLanguage = "en",
): LocaleCode {
  const raw = typeof hostContext?.locale === "string" && hostContext.locale.trim().length > 0
    ? hostContext.locale
    : fallbackLanguage;
  return String(raw).toLowerCase().startsWith("zh") ? "zh" : "en";
}

export function resolveHostTheme(hostContext: HostContextLike | undefined): ResolvedHostTheme {
  const theme: "dark" | "light" = hostContext?.theme === "dark" ? "dark" : "light";
  const vars = hostContext?.styles?.variables ?? {};
  const variables: readonly (readonly [string, string])[] = [
    ["--ss-bg", vars["--color-background-primary"] ?? (theme === "dark" ? "#16181d" : "#ffffff")],
    ["--ss-bg-2", vars["--color-background-secondary"] ?? (theme === "dark" ? "#1e2128" : "#f6f8fa")],
    ["--ss-text", vars["--color-text-primary"] ?? (theme === "dark" ? "#e6e8eb" : "#1f2328")],
    ["--ss-text-muted", vars["--color-text-secondary"] ?? (theme === "dark" ? "#9aa4b2" : "#59636e")],
    ["--ss-border", vars["--color-border-primary"] ?? (theme === "dark" ? "#333942" : "#d1d9e0")],
    ["--ss-accent", vars["--color-text-info"] ?? (theme === "dark" ? "#6cb6ff" : "#0969da")],
    ["--ss-danger", vars["--color-text-danger"] ?? (theme === "dark" ? "#ff8182" : "#cf222e")],
    ["--ss-success", vars["--color-text-success"] ?? (theme === "dark" ? "#57ab5a" : "#1a7f37")],
    ["--ss-warning", vars["--color-text-warning"] ?? (theme === "dark" ? "#e3b341" : "#9a6700")],
  ];
  return { theme, variables };
}
