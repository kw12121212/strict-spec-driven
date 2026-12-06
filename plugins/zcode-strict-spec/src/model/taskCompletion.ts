/**
 * Declared task-status completion counter.
 *
 * The sole computed summary shown by the viewer: counts tasks whose declared
 * status is `complete` against all declared tasks across sections.
 */

function stringField(record: unknown, key: string): string | undefined {
  if (typeof record === "object" && record !== null && key in record) {
    const value = (record as Record<string, unknown>)[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return value;
    }
  }
  return undefined;
}

export interface TaskCompletion {
  readonly done: number;
  readonly total: number;
}

export function taskCompletion(data: unknown): TaskCompletion | undefined {
  if (typeof data !== "object" || data === null) {
    return undefined;
  }
  const sections = (data as Record<string, unknown>).sections;
  if (typeof sections !== "object" || sections === null) {
    return undefined;
  }
  let done = 0;
  let total = 0;
  for (const tasks of Object.values(sections as Record<string, unknown>)) {
    if (typeof tasks !== "object" || tasks === null) {
      continue;
    }
    for (const task of Object.values(tasks as Record<string, unknown>)) {
      if (typeof task !== "object" || task === null) {
        continue;
      }
      total += 1;
      if (stringField(task, "status") === "complete") {
        done += 1;
      }
    }
  }
  return total === 0 ? undefined : { done, total };
}

export function parentDirectory(filePath: string): string {
  const slash = filePath.lastIndexOf("/");
  return slash === -1 ? "" : filePath.slice(0, slash);
}
