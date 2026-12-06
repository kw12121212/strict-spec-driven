/**
 * Taxonomy and serializable node model for the strict document tree.
 *
 * Mirrors the 10 canonical families under `.strict-spec-driven/` in fixed order:
 * config, architecture, roadmap, changes, scenes, specs, tech, lessons, sops, design-system.
 */
import type { TaskCompletion } from "./taskCompletion.ts";

export type { TaskCompletion };

export const FAMILY_ORDER = [
  "config",
  "architecture",
  "roadmap",
  "changes",
  "scenes",
  "specs",
  "tech",
  "lessons",
  "sops",
  "design-system",
] as const;

export type FamilyId = (typeof FAMILY_ORDER)[number];

export const FAMILY_SOURCES: Readonly<Record<FamilyId, readonly string[]>> = {
  config: ["config.yaml"],
  architecture: ["architecture.yaml"],
  roadmap: ["roadmap"],
  changes: ["changes"],
  scenes: ["scenes"],
  specs: ["specs"],
  tech: ["tech"],
  lessons: ["lessons"],
  sops: ["sops"],
  "design-system": ["design-system.yaml"],
};

export type NodeKind = "family" | "group" | "document" | "truncation";

export interface DocumentNode {
  readonly id: string;
  readonly kind: NodeKind;
  readonly path: string;
  readonly family: FamilyId;
  label: string;
  readonly archived: boolean;
  children?: DocumentNode[];
  loaded: boolean;
  truncated: boolean;
}

export interface DocumentRecord {
  readonly path: string;
  readonly family: FamilyId;
  label: string;
  artifactType?: string;
  known: boolean;
  status?: string;
  milestoneId?: string;
  milestoneOrder?: number;
  plannedChangeId?: string;
  plannedChangeMilestone?: string;
  specId?: string;
  requirementIds?: readonly string[];
  readonly archived: boolean;
}

export interface LocatedParseError {
  readonly kind: "parse";
  readonly message: string;
  readonly line: number;
  readonly column: number;
  readonly raw: string;
}

export interface ReadError {
  readonly kind: "read";
  readonly code: string;
  readonly message?: string;
}

export interface OwnedPlannedChangeEntry {
  readonly path: string;
  readonly id?: string;
  readonly label: string;
  readonly status?: string;
}

export type DocumentLoadResult =
  | {
    readonly ok: true;
    readonly path: string;
    readonly data: unknown;
    readonly raw: string;
    readonly artifactType?: string;
    readonly archivedOwned?: readonly OwnedPlannedChangeEntry[];
    readonly archivedOwnedTruncated?: boolean;
  }
  | {
    readonly ok: false;
    readonly path: string;
    readonly error: LocatedParseError | ReadError;
  };

export interface TreeState {
  readonly status: "empty" | "loading" | "ready" | "error";
  readonly errorCode?: string;
  readonly rootTruncated?: boolean;
  readonly families: readonly DocumentNode[];
  readonly documents: Readonly<Record<string, DocumentRecord>>;
  readonly changeCompletion?: Readonly<Record<string, TaskCompletion>>;
}
