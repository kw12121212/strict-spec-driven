import {
  asRecord,
  readDeltaSpecs,
  readMainSpecRequirements,
  readWorkflowConfig,
  type CitationDiagnostic,
} from "./requirement-citations.js";

/**
 * The optional maximum requirement statement length a project records in
 * requirement_statements.max_length. The gate is opt-in, so a project that records no maximum sees
 * no diagnostic, and it judges only what a change writes: recorded statements already over the
 * maximum block nothing until a change makes them longer.
 */

/** Length in characters as a reader counts them, not in UTF-16 units. */
function characterCount(text: string): number {
  return [...text].length;
}

/** The configured maximum, or undefined when the config records no usable one. */
export function readStatementMaxLength(rootDir: string): number | undefined {
  const value = asRecord(readWorkflowConfig(rootDir)?.requirement_statements)?.max_length;
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined;
}

/** The blocking diagnostics for statements a change adds, or makes longer, beyond the maximum. */
export function collectStatementLengthDiagnostics(rootDir: string, changeName: string): CitationDiagnostic[] {
  const maximum = readStatementMaxLength(rootDir);
  if (maximum === undefined) return [];

  const diagnostics: CitationDiagnostic[] = [];
  const mainSpecs = readMainSpecRequirements(rootDir);
  for (const delta of readDeltaSpecs(rootDir, changeName)) {
    const recorded = mainSpecs.find((spec) => spec.specId === delta.targetSpec)?.requirements;
    for (const operation of ["ADDED", "MODIFIED"] as const) {
      for (const [requirementId, body] of Object.entries(delta.operations[operation] ?? {})) {
        const statement = asRecord(body)?.statement;
        if (typeof statement !== "string") continue;
        const length = characterCount(statement);
        if (length <= maximum) continue;
        // Archive replaces the whole requirement, so a change to one scenario restates the
        // statement; only making it longer is this change's doing.
        const previous = operation === "MODIFIED" ? asRecord(recorded?.[requirementId])?.statement : undefined;
        if (typeof previous === "string" && length <= characterCount(previous)) continue;
        diagnostics.push({
          source: "requirement_statement_length",
          artifactPath: delta.artifactPath,
          fieldPath: `$.operations.${operation}.${requirementId}.statement`,
          message:
            `the statement of requirement '${requirementId}' of spec '${delta.targetSpec}' has ${length} characters, over the `
            + `requirement_statements.max_length of ${maximum}; split it into separate requirements or move detail into scenarios `
            + `through 'strict-spec-cli generate ${changeName} delta-spec', then rerun 'strict-spec-cli ready ${changeName}'`,
          expected: `at most ${maximum} characters`,
          actual: `${length} characters`,
        });
      }
    }
  }
  return diagnostics;
}
