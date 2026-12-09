// The artifacts `generate` authors and the artifact type each one writes. A leaf module, so help,
// protocol, and generation code can share one list without importing one another.

export const GENERATABLE_ARTIFACTS = ["proposal", "design", "questions", "tasks", "delta-spec", "delta-tech", "delta-scene"] as const;
export type GeneratableArtifact = (typeof GENERATABLE_ARTIFACTS)[number];

/** The artifact type each generate artifact writes, as the schema registry and inventory name it. */
export const GENERATABLE_ARTIFACT_TYPES: Readonly<Record<GeneratableArtifact, string>> = {
  proposal: "change_proposal",
  design: "change_design",
  questions: "question_list",
  tasks: "task_list",
  "delta-spec": "delta_spec",
  "delta-tech": "delta_tech",
  "delta-scene": "delta_scene",
};

export function isGeneratableArtifact(value: string): value is GeneratableArtifact {
  return (GENERATABLE_ARTIFACTS as readonly string[]).includes(value);
}
