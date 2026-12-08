/**
 * Classifier for declared strict YAML `artifact_type` values.
 */

export const KNOWN_ARTIFACT_TYPES: ReadonlySet<string> = new Set([
  "workflow_config",
  "architecture",
  "roadmap_index",
  "roadmap_milestone",
  "planned_change",
  "change_proposal",
  "change_design",
  "task_list",
  "change_evidence",
  "question_list",
  "delta_spec",
  "delta_tech",
  "delta_scene",
  "scenes_index",
  "scene",
  "spec_index",
  "main_spec",
  "tech_index",
  "main_tech",
  "lessons_index",
  "lesson",
  "sops_index",
  "sop_category",
  "sop",
  "design_system",
]);

export function isKnownArtifactType(artifactType: string | undefined): boolean {
  return artifactType !== undefined && KNOWN_ARTIFACT_TYPES.has(artifactType);
}

export function declaredArtifactType(data: unknown): string | undefined {
  if (typeof data === "object" && data !== null && "artifact_type" in data) {
    const declared = (data as { artifact_type?: unknown }).artifact_type;
    if (typeof declared === "string" && declared.length > 0) {
      return declared;
    }
  }
  return undefined;
}
