/**
 * Pure DOM-injectable renderers for every strict artifact type (all 24 known
 * types), the generic structured fallback, additional-fields append, syntax-
 * highlighted raw YAML source view, and located parse/read error views.
 *
 * All text flows exclusively through `createEl`/`createButton` text nodes —
 * zero `innerHTML` anywhere.
 */
import type { DocumentRecord, LocatedParseError, OwnedPlannedChangeEntry, ReadError } from "../model/nodes.ts";
import { designView, evidenceView, proposalView, questionsView, tasksView } from "../view/changeParts.ts";
import {
  architectureView,
  configView,
  designSystemView,
  lessonsIndexView,
  lessonView,
  sopCategoryView,
  sopsIndexView,
  sopView,
  techIndexView,
  techStandardView,
} from "../view/contextParts.ts";
import type { DesignTokenNode } from "../view/contextParts.ts";
import { deltaSceneView, deltaSpecView, deltaTechView } from "../view/deltaParts.ts";
import type { RequirementBody, SceneStep, TechRule } from "../view/deltaParts.ts";
import { documentParts } from "../view/documentParts.ts";
import type { DocumentBlock, DocumentField, DocumentPart } from "../view/documentParts.ts";
import { translate } from "../view/locales.ts";
import type { LocaleCode, LocaleKey } from "../view/locales.ts";
import type { HeaderFact } from "../view/recordFields.ts";
import {
  milestoneView,
  orderedIndexMilestones,
  ownedPlannedChanges,
  plannedChangeView,
  resolveMilestoneTarget,
  resolvePlannedChangeTarget,
  roadmapIndexView,
} from "../view/roadmapParts.ts";
import { resolveSpecTarget, scenesIndexView, sceneView } from "../view/sceneParts.ts";
import { requirementAnchor, specIndexView, specView } from "../view/specParts.ts";
import { highlightYaml } from "../view/yamlHighlight.ts";
import { createButton, createEl } from "./dom.ts";
import type { DomChild, DomLikeDocument, DomLikeElement } from "./dom.ts";

export interface RenderDocContext {
  readonly doc: DomLikeDocument;
  readonly locale: LocaleCode;
  readonly path: string;
  readonly archived: boolean;
  readonly documents: Readonly<Record<string, DocumentRecord>>;
  readonly activeAnchor?: string;
  readonly archivedOwned?: readonly OwnedPlannedChangeEntry[];
  readonly archivedOwnedTruncated?: boolean;
  readonly onNavigate: (path: string, anchor?: string) => void;
}

function t(ctx: RenderDocContext, key: LocaleKey, params?: Readonly<Record<string, string | number>>): string {
  return translate(ctx.locale, key, params);
}

function badgeClassForStatus(status: string | undefined): string {
  switch ((status ?? "").toLowerCase()) {
    case "complete":
    case "completed":
    case "done":
    case "active":
    case "accepted":
    case "promoted":
      return "ss-badge ss-badge-success";
    case "in_progress":
    case "in-progress":
    case "planning":
    case "planned":
    case "draft":
    case "paused":
      return "ss-badge ss-badge-warning";
    case "obsolete":
    case "retired":
    case "blocked":
    case "cancelled":
    case "rejected":
      return "ss-badge ss-badge-danger";
    default:
      return "ss-badge";
  }
}

function badgeClassForStrength(strength: string | undefined): string {
  switch ((strength ?? "").toUpperCase()) {
    case "MUST":
      return "ss-badge ss-badge-danger";
    case "SHOULD":
      return "ss-badge ss-badge-warning";
    case "MAY":
      return "ss-badge ss-badge-accent";
    default:
      return "ss-badge";
  }
}

function badgeClassForOperation(operation: string): string {
  switch (operation.toUpperCase()) {
    case "ADDED":
      return "ss-badge ss-badge-success";
    case "MODIFIED":
      return "ss-badge ss-badge-warning";
    case "REMOVED":
      return "ss-badge ss-badge-danger";
    default:
      return "ss-badge";
  }
}

function statusBadge(doc: DomLikeDocument, status: string | undefined): DomLikeElement | null {
  if (status === undefined) {
    return null;
  }
  return createEl(doc, "span", { class: badgeClassForStatus(status) }, status);
}

function renderHeaderFacts(doc: DomLikeDocument, facts: readonly HeaderFact[]): DomLikeElement | null {
  if (facts.length === 0) {
    return null;
  }
  const wrap = createEl(doc, "div", { class: "ss-facts" });
  for (const fact of facts) {
    wrap.appendChild(
      createEl(
        doc,
        "span",
        { class: "ss-fact" },
        createEl(doc, "span", { class: "ss-fact-key" }, `${fact.key}:`),
        createEl(doc, "span", {}, fact.text),
      ),
    );
  }
  return wrap;
}

function renderSection(
  doc: DomLikeDocument,
  title: string,
  children: readonly DomChild[],
  badge?: DomLikeElement | null,
): DomLikeElement {
  const head = createEl(doc, "h3", { class: "ss-section-title" }, createEl(doc, "span", {}, title), badge ?? null);
  return createEl(doc, "section", { class: "ss-section" }, head, ...children);
}

function renderStringList(doc: DomLikeDocument, items: readonly string[]): DomLikeElement {
  const ul = createEl(doc, "ul", { class: "ss-list" });
  for (const item of items) {
    ul.appendChild(createEl(doc, "li", {}, item));
  }
  return ul;
}

function resolveDocPath(documents: Readonly<Record<string, DocumentRecord>>, rawPath: string | undefined): DocumentRecord | undefined {
  if (rawPath === undefined || rawPath.trim().length === 0) {
    return undefined;
  }
  const cleaned = rawPath.replaceAll("\\", "/").replace(/^\.\//u, "");
  if (documents[cleaned] !== undefined) {
    return documents[cleaned];
  }
  const prefixed = cleaned.startsWith(".strict-spec-driven/") ? cleaned : `.strict-spec-driven/${cleaned}`;
  return documents[prefixed];
}

function renderLinkOrText(
  ctx: RenderDocContext,
  label: string,
  targetPath: string | undefined,
  anchor?: string,
  showUnresolvedWhenMissing = false,
): DomLikeElement {
  if (targetPath !== undefined) {
    return createButton(ctx.doc, label, () => ctx.onNavigate(targetPath, anchor), {
      class: "ss-link",
      "data-nav-target": targetPath,
      ...(anchor !== undefined ? { "data-nav-anchor": anchor } : {}),
    });
  }
  if (showUnresolvedWhenMissing) {
    return createEl(
      ctx.doc,
      "span",
      { class: "ss-row-inline", "data-unresolved": "true" },
      createEl(ctx.doc, "span", { class: "ss-mono" }, label),
      createEl(ctx.doc, "span", { class: "ss-unresolved" }, t(ctx, "panel.doc.unresolved")),
    );
  }
  return createEl(ctx.doc, "span", {}, label);
}

// ---------------------------------------------------------------------------
// Generic structured renderer (shared by unknown fallback and additional-fields)

function renderPart(doc: DomLikeDocument, part: DocumentPart): DomLikeElement {
  if (part.kind === "scalar") {
    return createEl(doc, part.multiline ? "p" : "span", { class: part.multiline ? "ss-para" : undefined }, part.text);
  }
  if (part.kind === "sequence") {
    const ul = createEl(doc, "ul", { class: "ss-list" });
    for (const item of part.items) {
      ul.appendChild(createEl(doc, "li", {}, renderPart(doc, item)));
    }
    return ul;
  }
  const details = createEl(doc, "details", { class: "ss-details", open: true });
  details.appendChild(createEl(doc, "summary", {}, `{${part.fields.length}}`));
  for (const field of part.fields) {
    details.appendChild(renderField(doc, field));
  }
  return details;
}

function renderField(doc: DomLikeDocument, field: DocumentField): DomLikeElement {
  if (field.value.kind === "mapping") {
    const details = createEl(doc, "details", { class: "ss-details" });
    details.appendChild(createEl(doc, "summary", {}, field.key));
    for (const child of field.value.fields) {
      details.appendChild(renderField(doc, child));
    }
    return details;
  }
  if (field.value.kind === "sequence") {
    return createEl(
      doc,
      "div",
      {},
      createEl(doc, "div", { class: "ss-kv-key" }, field.key),
      renderPart(doc, field.value),
    );
  }
  return createEl(
    doc,
    "div",
    { class: "ss-kv-row" },
    createEl(doc, "span", { class: "ss-kv-key" }, `${field.key}:`),
    renderPart(doc, field.value),
  );
}

export function renderGenericBlocks(doc: DomLikeDocument, blocks: readonly DocumentBlock[]): DomLikeElement[] {
  return blocks.map((block) => {
    if (block.kind === "paragraph") {
      return renderSection(doc, block.title, [createEl(doc, "p", { class: "ss-para" }, block.text)]);
    }
    if (block.kind === "list") {
      const ul = createEl(doc, "ul", { class: "ss-list" });
      for (const item of block.items) {
        ul.appendChild(createEl(doc, "li", {}, renderPart(doc, item)));
      }
      return renderSection(doc, block.title, [ul]);
    }
    return renderSection(
      doc,
      block.title,
      block.fields.map((field) => renderField(doc, field)),
    );
  });
}

function appendAdditional(ctx: RenderDocContext, container: DomLikeElement, additional: readonly DocumentBlock[]): void {
  if (additional.length === 0) {
    return;
  }
  container.appendChild(
    renderSection(ctx.doc, t(ctx, "panel.doc.additionalFields"), renderGenericBlocks(ctx.doc, additional)),
  );
}

function renderGenericDocument(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const parts = documentParts(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "generic" });
  if (parts.header.length === 0 && parts.blocks.length === 0) {
    root.appendChild(createEl(ctx.doc, "p", { class: "ss-muted" }, t(ctx, "panel.doc.empty")));
    return root;
  }
  const facts = renderHeaderFacts(ctx.doc, parts.header);
  if (facts !== null) {
    root.appendChild(facts);
  }
  for (const block of renderGenericBlocks(ctx.doc, parts.blocks)) {
    root.appendChild(block);
  }
  return root;
}

// ---------------------------------------------------------------------------
// Shared Requirement / Scene Step / Tech Rule cards

function renderRequirementCard(ctx: RenderDocContext, req: RequirementBody, specId?: string): DomLikeElement {
  const anchorId = specId !== undefined ? requirementAnchor(specId, req.id) : undefined;
  const anchored = anchorId !== undefined && ctx.activeAnchor === anchorId;
  const card = createEl(ctx.doc, "div", {
    class: "ss-card",
    ...(anchorId !== undefined ? { id: anchorId } : {}),
    ...(anchored ? { "data-anchored": "true" } : {}),
  });
  card.appendChild(
    createEl(
      ctx.doc,
      "div",
      { class: "ss-card-head" },
      req.strength !== undefined ? createEl(ctx.doc, "span", { class: badgeClassForStrength(req.strength) }, req.strength) : null,
      createEl(ctx.doc, "strong", { class: "ss-mono" }, req.id),
    ),
  );
  if (req.statement !== undefined) {
    card.appendChild(createEl(ctx.doc, "p", { class: "ss-para" }, req.statement));
  }
  if (req.reason !== undefined) {
    card.appendChild(
      createEl(
        ctx.doc,
        "div",
        { class: "ss-kv-row" },
        createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.delta.reason")}:`),
        createEl(ctx.doc, "span", {}, req.reason),
      ),
    );
  }
  if (req.scenarios.length > 0) {
    for (const scenario of req.scenarios) {
      const box = createEl(
        ctx.doc,
        "div",
        { class: "ss-details" },
        createEl(ctx.doc, "div", { class: "ss-kv-key ss-mono" }, scenario.id),
      );
      const ul = createEl(ctx.doc, "ul", { class: "ss-list" });
      for (const step of scenario.steps) {
        ul.appendChild(
          createEl(
            ctx.doc,
            "li",
            {},
            createEl(ctx.doc, "span", { class: "ss-step-kw" }, step.kind),
            createEl(ctx.doc, "span", {}, step.text),
          ),
        );
      }
      box.appendChild(ul);
      card.appendChild(box);
    }
  }
  return card;
}

function renderSceneStepCard(ctx: RenderDocContext, step: SceneStep, isRemoved = false): DomLikeElement {
  const card = createEl(ctx.doc, "div", { class: "ss-card" });
  card.appendChild(createEl(ctx.doc, "div", { class: "ss-card-head" }, createEl(ctx.doc, "strong", { class: "ss-mono" }, step.id)));
  if (step.action !== undefined) {
    card.appendChild(createEl(ctx.doc, "p", { class: "ss-para" }, step.action));
  }
  if (step.reason !== undefined) {
    card.appendChild(
      createEl(
        ctx.doc,
        "div",
        { class: "ss-kv-row" },
        createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.delta.reason")}:`),
        createEl(ctx.doc, "span", {}, step.reason),
      ),
    );
  }
  if (!isRemoved) {
    if (step.coveredBy.length > 0) {
      const row = createEl(
        ctx.doc,
        "div",
        { class: "ss-row-inline" },
        createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.scene.coveredBy")}:`),
      );
      for (const ref of step.coveredBy) {
        const target = resolveSpecTarget(ctx.documents, ref.specId, ref.requirementId);
        const label = `${ref.specId}:${ref.requirementId}`;
        row.appendChild(
          renderLinkOrText(
            ctx,
            label,
            target?.path,
            target !== undefined ? requirementAnchor(ref.specId, ref.requirementId) : undefined,
            true,
          ),
        );
      }
      card.appendChild(row);
    } else if (step.noCoverageReason !== undefined) {
      card.appendChild(
        createEl(
          ctx.doc,
          "div",
          { class: "ss-kv-row", "data-step-waived": "true" },
          createEl(ctx.doc, "span", { class: "ss-badge" }, t(ctx, "view.scene.waived")),
          createEl(ctx.doc, "span", {}, step.noCoverageReason),
        ),
      );
    } else {
      card.appendChild(
        createEl(ctx.doc, "div", { class: "ss-warn-box", "data-step-uncovered": "true" }, t(ctx, "view.scene.uncovered")),
      );
    }
  }
  return card;
}

function renderTechRuleCard(ctx: RenderDocContext, rule: TechRule): DomLikeElement {
  const card = createEl(ctx.doc, "div", { class: "ss-card" });
  card.appendChild(
    createEl(
      ctx.doc,
      "div",
      { class: "ss-card-head" },
      rule.strength !== undefined ? createEl(ctx.doc, "span", { class: badgeClassForStrength(rule.strength) }, rule.strength) : null,
      createEl(ctx.doc, "strong", { class: "ss-mono" }, rule.id),
      rule.enforcement?.method !== undefined
        ? createEl(ctx.doc, "span", { class: "ss-badge" }, `${t(ctx, "view.tech.enforcement")}: ${rule.enforcement.method}`)
        : null,
    ),
  );
  if (rule.statement !== undefined) {
    card.appendChild(createEl(ctx.doc, "p", { class: "ss-para" }, rule.statement));
  }
  if (rule.rationale !== undefined) {
    card.appendChild(
      createEl(
        ctx.doc,
        "div",
        { class: "ss-kv-row" },
        createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.design.rationale")}:`),
        createEl(ctx.doc, "span", {}, rule.rationale),
      ),
    );
  }
  if (rule.enforcement?.detail !== undefined) {
    card.appendChild(createEl(ctx.doc, "p", { class: "ss-para ss-muted" }, rule.enforcement.detail));
  }
  if (rule.examples !== undefined) {
    if (rule.examples.good.length > 0) {
      card.appendChild(createEl(ctx.doc, "div", { class: "ss-kv-key" }, t(ctx, "view.tech.examplesGood")));
      card.appendChild(renderStringList(ctx.doc, rule.examples.good));
    }
    if (rule.examples.bad.length > 0) {
      card.appendChild(createEl(ctx.doc, "div", { class: "ss-kv-key" }, t(ctx, "view.tech.examplesBad")));
      card.appendChild(renderStringList(ctx.doc, rule.examples.bad));
    }
  }
  if (rule.exceptions.length > 0) {
    card.appendChild(createEl(ctx.doc, "div", { class: "ss-kv-key" }, t(ctx, "view.tech.exceptions")));
    card.appendChild(renderStringList(ctx.doc, rule.exceptions));
  }
  if (rule.reason !== undefined) {
    card.appendChild(
      createEl(
        ctx.doc,
        "div",
        { class: "ss-kv-row" },
        createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.delta.reason")}:`),
        createEl(ctx.doc, "span", {}, rule.reason),
      ),
    );
  }
  return card;
}

// ---------------------------------------------------------------------------
// Dedicated Change & Delta Renderers

function renderProposal(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = proposalView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "change_proposal" });
  if (view.body.change !== undefined) {
    root.appendChild(
      createEl(
        ctx.doc,
        "div",
        { class: "ss-title-row" },
        createEl(ctx.doc, "h2", { class: "ss-title" }, view.body.change.id ?? ctx.path),
        statusBadge(ctx.doc, view.body.change.status),
      ),
    );
  }
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  if (view.body.what.length > 0) {
    root.appendChild(renderSection(ctx.doc, t(ctx, "view.proposal.what"), [renderStringList(ctx.doc, view.body.what)]));
  }
  if (view.body.why.length > 0) {
    root.appendChild(renderSection(ctx.doc, t(ctx, "view.proposal.why"), [renderStringList(ctx.doc, view.body.why)]));
  }
  if (view.body.in.length > 0 || view.body.out.length > 0) {
    root.appendChild(
      createEl(
        ctx.doc,
        "div",
        { class: "ss-grid-2" },
        renderSection(ctx.doc, t(ctx, "view.proposal.scopeIn"), [renderStringList(ctx.doc, view.body.in)]),
        renderSection(ctx.doc, t(ctx, "view.proposal.scopeOut"), [renderStringList(ctx.doc, view.body.out)]),
      ),
    );
  }
  if (view.body.unchanged.length > 0) {
    root.appendChild(renderSection(ctx.doc, t(ctx, "view.proposal.unchanged"), [renderStringList(ctx.doc, view.body.unchanged)]));
  }
  if (view.body.roadmap !== undefined && (view.body.roadmap.milestone !== undefined || view.body.roadmap.plannedChange !== undefined)) {
    const items: DomChild[] = [];
    if (view.body.roadmap.milestone !== undefined) {
      const target = resolveMilestoneTarget(ctx.documents, view.body.roadmap.milestone);
      items.push(
        createEl(
          ctx.doc,
          "div",
          { class: "ss-row-inline" },
          createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.roadmap.owningMilestone")}:`),
          renderLinkOrText(ctx, view.body.roadmap.milestone, target?.path),
        ),
      );
    }
    if (view.body.roadmap.plannedChange !== undefined) {
      const target = resolvePlannedChangeTarget(ctx.documents, view.body.roadmap.plannedChange);
      items.push(
        createEl(
          ctx.doc,
          "div",
          { class: "ss-row-inline" },
          createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.proposal.plannedChange")}:`),
          renderLinkOrText(ctx, view.body.roadmap.plannedChange, target?.path),
        ),
      );
    }
    root.appendChild(renderSection(ctx.doc, t(ctx, "view.proposal.roadmap"), items));
  }
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderDesign(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = designView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "change_design" });
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  if (view.body.approach.length > 0) {
    root.appendChild(
      renderSection(
        ctx.doc,
        t(ctx, "view.design.approach"),
        view.body.approach.map((para) => createEl(ctx.doc, "p", { class: "ss-para" }, para)),
      ),
    );
  }
  if (view.body.decisions.length > 0) {
    root.appendChild(
      renderSection(
        ctx.doc,
        t(ctx, "view.design.decisions"),
        view.body.decisions.map((decision) =>
          createEl(
            ctx.doc,
            "div",
            { class: "ss-card" },
            createEl(ctx.doc, "strong", { class: "ss-mono" }, decision.id),
            createEl(ctx.doc, "p", { class: "ss-para" }, decision.text),
            createEl(
              ctx.doc,
              "div",
              { class: "ss-kv-row" },
              createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.design.rationale")}:`),
              createEl(ctx.doc, "span", {}, decision.rationale),
            ),
          )),
      ),
    );
  }
  if (view.body.alternatives.length > 0) {
    root.appendChild(
      renderSection(
        ctx.doc,
        t(ctx, "view.design.alternatives"),
        view.body.alternatives.map((alt) =>
          createEl(
            ctx.doc,
            "div",
            { class: "ss-card" },
            createEl(ctx.doc, "strong", {}, alt.option),
            createEl(ctx.doc, "p", { class: "ss-para ss-muted" }, alt.reason),
          )),
      ),
    );
  }
  if (view.body.risks.length > 0) {
    root.appendChild(renderSection(ctx.doc, t(ctx, "view.design.risks"), [renderStringList(ctx.doc, view.body.risks)]));
  }
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderTasks(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = tasksView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "task_list" });
  if (view.body.overall !== undefined) {
    root.appendChild(
      createEl(
        ctx.doc,
        "div",
        { class: "ss-title-row" },
        createEl(ctx.doc, "h2", { class: "ss-title" }, t(ctx, "view.tasks.overall")),
        createEl(
          ctx.doc,
          "span",
          {
            class: view.body.overall.done === view.body.overall.total ? "ss-badge ss-badge-success" : "ss-badge ss-badge-accent",
            "data-overall-completion": `${view.body.overall.done}/${view.body.overall.total}`,
          },
          `${view.body.overall.done}/${view.body.overall.total}`,
        ),
      ),
    );
  }
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  for (const section of view.body.sections) {
    const ul = createEl(ctx.doc, "ul", { class: "ss-checklist" });
    for (const task of section.tasks) {
      ul.appendChild(
        createEl(
          ctx.doc,
          "li",
          { class: "ss-task-row", "data-task-status": task.done ? "complete" : "pending" },
          createEl(
            ctx.doc,
            "span",
            { class: task.done ? "ss-badge ss-badge-success" : "ss-badge ss-badge-warning" },
            task.done ? t(ctx, "view.tasks.done") : t(ctx, "view.tasks.pending"),
          ),
          createEl(
            ctx.doc,
            "div",
            { class: "ss-task-body" },
            createEl(ctx.doc, "strong", { class: "ss-mono" }, task.id),
            createEl(ctx.doc, "p", { class: "ss-para" }, task.text),
            task.command !== undefined
              ? createEl(ctx.doc, "code", { class: "ss-code" }, task.command)
              : null,
          ),
        ),
      );
    }
    root.appendChild(
      renderSection(
        ctx.doc,
        section.id,
        [ul],
        createEl(ctx.doc, "span", { class: "ss-badge" }, `${section.completion.done}/${section.completion.total}`),
      ),
    );
  }
  if (view.body.gates !== undefined && (view.body.gates.validationTask !== undefined || view.body.gates.unitTestTask !== undefined)) {
    const items: DomChild[] = [];
    if (view.body.gates.validationTask !== undefined) {
      items.push(
        createEl(
          ctx.doc,
          "div",
          { class: "ss-kv-row" },
          createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.tasks.validationGate")}:`),
          createEl(ctx.doc, "code", { class: "ss-code" }, view.body.gates.validationTask),
        ),
      );
    }
    if (view.body.gates.unitTestTask !== undefined) {
      items.push(
        createEl(
          ctx.doc,
          "div",
          { class: "ss-kv-row" },
          createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.tasks.unitTestGate")}:`),
          createEl(ctx.doc, "code", { class: "ss-code" }, view.body.gates.unitTestTask),
        ),
      );
    }
    root.appendChild(renderSection(ctx.doc, t(ctx, "view.tasks.gates"), items));
  }
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderQuestions(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = questionsView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "question_list" });
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);

  root.appendChild(
    renderSection(
      ctx.doc,
      t(ctx, "view.questions.open"),
      view.body.open.length === 0
        ? [createEl(ctx.doc, "p", { class: "ss-muted" }, t(ctx, "view.questions.emptyOpen"))]
        : view.body.open.map((q) =>
          createEl(
            ctx.doc,
            "div",
            { class: "ss-card" },
            createEl(
              ctx.doc,
              "div",
              { class: "ss-card-head" },
              createEl(ctx.doc, "strong", { class: "ss-mono" }, q.id),
              q.kind !== undefined ? createEl(ctx.doc, "span", { class: "ss-badge ss-badge-warning" }, q.kind) : null,
            ),
            createEl(ctx.doc, "p", { class: "ss-para" }, q.question),
            q.context !== undefined ? createEl(ctx.doc, "p", { class: "ss-para ss-muted" }, q.context) : null,
          )),
      createEl(ctx.doc, "span", { class: view.body.open.length > 0 ? "ss-badge ss-badge-warning" : "ss-badge" }, String(view.body.open.length)),
    ),
  );

  root.appendChild(
    renderSection(
      ctx.doc,
      t(ctx, "view.questions.resolved"),
      view.body.resolved.length === 0
        ? [createEl(ctx.doc, "p", { class: "ss-muted" }, t(ctx, "view.questions.emptyResolved"))]
        : view.body.resolved.map((q) =>
          createEl(
            ctx.doc,
            "div",
            { class: "ss-card" },
            createEl(
              ctx.doc,
              "div",
              { class: "ss-card-head" },
              createEl(ctx.doc, "strong", { class: "ss-mono" }, q.id),
              q.answeredBy !== undefined ? createEl(ctx.doc, "span", { class: "ss-badge ss-badge-success" }, q.answeredBy) : null,
            ),
            createEl(ctx.doc, "p", { class: "ss-para" }, q.question),
            q.answer !== undefined
              ? createEl(
                ctx.doc,
                "div",
                { class: "ss-kv-row" },
                createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.questions.answer")}:`),
                createEl(ctx.doc, "span", {}, q.answer),
              )
              : null,
          )),
      createEl(ctx.doc, "span", { class: "ss-badge ss-badge-success" }, String(view.body.resolved.length)),
    ),
  );
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderDeltaSpec(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = deltaSpecView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "delta_spec" });
  root.appendChild(
    createEl(
      ctx.doc,
      "div",
      { class: "ss-title-row" },
      createEl(ctx.doc, "h2", { class: "ss-title" }, view.body.newSpec?.title ?? view.body.targetSpec ?? ctx.path),
      view.body.targetSpec !== undefined ? createEl(ctx.doc, "span", { class: "ss-badge ss-mono" }, view.body.targetSpec) : null,
    ),
  );
  if (view.body.newSpec?.path !== undefined) {
    root.appendChild(createEl(ctx.doc, "p", { class: "ss-subtitle" }, `${t(ctx, "view.delta.newArtifact")}: ${view.body.newSpec.path}`));
  }
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  for (const op of view.body.operations) {
    root.appendChild(
      renderSection(
        ctx.doc,
        op.operation,
        op.items.map((req) => renderRequirementCard(ctx, req, view.body.targetSpec)),
        createEl(ctx.doc, "span", { class: badgeClassForOperation(op.operation) }, `${op.operation} (${op.items.length})`),
      ),
    );
  }
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderDeltaScene(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = deltaSceneView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "delta_scene" });
  root.appendChild(
    createEl(
      ctx.doc,
      "div",
      { class: "ss-title-row" },
      createEl(ctx.doc, "h2", { class: "ss-title" }, view.body.newScene?.title ?? view.body.targetScene ?? ctx.path),
      view.body.targetScene !== undefined ? createEl(ctx.doc, "span", { class: "ss-badge ss-mono" }, view.body.targetScene) : null,
    ),
  );
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  if (view.body.newScene !== undefined) {
    if (view.body.newScene.actors.length > 0) {
      root.appendChild(
        renderSection(
          ctx.doc,
          t(ctx, "view.scene.actors"),
          view.body.newScene.actors.map((a) =>
            createEl(ctx.doc, "div", { class: "ss-kv-row" }, createEl(ctx.doc, "strong", {}, a.name), a.role ? createEl(ctx.doc, "span", {}, `— ${a.role}`) : null)),
        ),
      );
    }
    if (view.body.newScene.preconditions.length > 0) {
      root.appendChild(renderSection(ctx.doc, t(ctx, "view.scene.preconditions"), [renderStringList(ctx.doc, view.body.newScene.preconditions)]));
    }
  }
  for (const op of view.body.operations) {
    const isRemoved = op.operation === "REMOVED";
    const children: DomChild[] = [];
    if (op.mainFlow.length > 0) {
      children.push(createEl(ctx.doc, "div", { class: "ss-kv-key" }, t(ctx, "view.scene.mainFlow")));
      for (const step of op.mainFlow) {
        children.push(renderSceneStepCard(ctx, step, isRemoved));
      }
    }
    for (const flow of op.exceptionFlows) {
      const flowCard = createEl(
        ctx.doc,
        "div",
        { class: "ss-section" },
        createEl(ctx.doc, "div", { class: "ss-card-head" }, createEl(ctx.doc, "strong", { class: "ss-mono" }, flow.id)),
        flow.trigger !== undefined
          ? createEl(ctx.doc, "div", { class: "ss-kv-row" }, createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.scene.trigger")}:`), createEl(ctx.doc, "span", {}, flow.trigger))
          : null,
        ...flow.steps.map((step) => renderSceneStepCard(ctx, step, isRemoved)),
      );
      children.push(flowCard);
    }
    root.appendChild(
      renderSection(
        ctx.doc,
        op.operation,
        children,
        createEl(ctx.doc, "span", { class: badgeClassForOperation(op.operation) }, op.operation),
      ),
    );
  }
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderDeltaTech(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = deltaTechView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "delta_tech" });
  root.appendChild(
    createEl(
      ctx.doc,
      "div",
      { class: "ss-title-row" },
      createEl(ctx.doc, "h2", { class: "ss-title" }, view.body.newStandard?.title ?? view.body.targetStandard ?? ctx.path),
      view.body.newStandard?.category !== undefined ? createEl(ctx.doc, "span", { class: "ss-badge ss-badge-accent" }, view.body.newStandard.category) : null,
    ),
  );
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  for (const op of view.body.operations) {
    root.appendChild(
      renderSection(
        ctx.doc,
        op.operation,
        op.items.map((rule) => renderTechRuleCard(ctx, rule)),
        createEl(ctx.doc, "span", { class: badgeClassForOperation(op.operation) }, `${op.operation} (${op.items.length})`),
      ),
    );
  }
  appendAdditional(ctx, root, view.additional);
  return root;
}

// ---------------------------------------------------------------------------
// Dedicated Roadmap Renderers

function renderRoadmapIndex(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = roadmapIndexView(data);
  const ordered = orderedIndexMilestones(view.body.milestones, ctx.documents);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "roadmap_index" });
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  root.appendChild(
    renderSection(
      ctx.doc,
      t(ctx, "view.roadmap.milestones"),
      ordered.map((entry) => {
        const target = resolveMilestoneTarget(ctx.documents, entry.id, entry.path);
        return createEl(
          ctx.doc,
          "div",
          { class: "ss-card" },
          createEl(
            ctx.doc,
            "div",
            { class: "ss-card-head" },
            entry.order !== undefined ? createEl(ctx.doc, "span", { class: "ss-badge" }, `#${entry.order}`) : null,
            renderLinkOrText(ctx, entry.title ?? entry.id, target?.path),
            statusBadge(ctx.doc, entry.status),
          ),
          createEl(ctx.doc, "div", { class: "ss-subtitle" }, entry.path ?? entry.id),
        );
      }),
      createEl(ctx.doc, "span", { class: "ss-badge" }, String(ordered.length)),
    ),
  );
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderMilestone(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = milestoneView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "roadmap_milestone" });
  root.appendChild(
    createEl(
      ctx.doc,
      "div",
      { class: "ss-title-row" },
      createEl(ctx.doc, "h2", { class: "ss-title" }, view.body.milestone?.title ?? view.body.milestone?.id ?? ctx.path),
      statusBadge(ctx.doc, view.body.status),
    ),
  );
  if (view.body.milestone?.id !== undefined) {
    root.appendChild(createEl(ctx.doc, "p", { class: "ss-subtitle" }, view.body.milestone.id));
  }
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  if (view.body.goal !== undefined) {
    root.appendChild(renderSection(ctx.doc, t(ctx, "view.roadmap.goal"), [createEl(ctx.doc, "p", { class: "ss-para" }, view.body.goal)]));
  }
  if (view.body.in.length > 0 || view.body.out.length > 0) {
    root.appendChild(
      createEl(
        ctx.doc,
        "div",
        { class: "ss-grid-2" },
        renderSection(ctx.doc, t(ctx, "view.proposal.scopeIn"), [renderStringList(ctx.doc, view.body.in)]),
        renderSection(ctx.doc, t(ctx, "view.proposal.scopeOut"), [renderStringList(ctx.doc, view.body.out)]),
      ),
    );
  }
  if (view.body.doneCriteria.length > 0) {
    const ul = createEl(ctx.doc, "ul", { class: "ss-checklist" });
    for (const criterion of view.body.doneCriteria) {
      ul.appendChild(createEl(ctx.doc, "li", { class: "ss-task-row" }, createEl(ctx.doc, "span", { class: "ss-mono" }, "[ ]"), createEl(ctx.doc, "span", {}, criterion)));
    }
    root.appendChild(renderSection(ctx.doc, t(ctx, "view.roadmap.doneCriteria"), [ul]));
  }
  if (view.body.milestone?.id !== undefined) {
    const owned = ctx.archived
      ? (ctx.archivedOwned ?? [])
      : ownedPlannedChanges(ctx.documents, view.body.milestone.id);
    const ownedChildren: DomChild[] = owned.length === 0
      ? [createEl(ctx.doc, "p", { class: "ss-muted" }, t(ctx, "view.roadmap.noOwned"))]
      : owned.map((entry) =>
        createEl(
          ctx.doc,
          "div",
          { class: "ss-card" },
          createEl(
            ctx.doc,
            "div",
            { class: "ss-card-head" },
            renderLinkOrText(ctx, entry.id ?? entry.label, entry.path),
            statusBadge(ctx.doc, entry.status),
          ),
          createEl(ctx.doc, "div", { class: "ss-subtitle" }, entry.path),
        ));
    if (ctx.archivedOwnedTruncated) {
      ownedChildren.push(createEl(ctx.doc, "div", { class: "ss-warn-box" }, t(ctx, "view.roadmap.ownedTruncated")));
    }
    root.appendChild(
      renderSection(
        ctx.doc,
        t(ctx, "view.roadmap.ownedPlannedChanges"),
        ownedChildren,
        createEl(ctx.doc, "span", { class: "ss-badge" }, String(owned.length)),
      ),
    );
  }
  if (view.body.intakeQuestions.length > 0) {
    root.appendChild(
      renderSection(
        ctx.doc,
        t(ctx, "view.roadmap.intakeQuestions"),
        view.body.intakeQuestions.map((q) =>
          createEl(
            ctx.doc,
            "div",
            { class: "ss-card" },
            createEl(ctx.doc, "strong", { class: "ss-mono" }, q.id),
            createEl(ctx.doc, "p", { class: "ss-para" }, q.question),
            q.context ? createEl(ctx.doc, "div", { class: "ss-kv-row" }, createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.questions.context")}:`), createEl(ctx.doc, "span", {}, q.context)) : null,
            q.impact ? createEl(ctx.doc, "div", { class: "ss-kv-row" }, createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.roadmap.impact")}:`), createEl(ctx.doc, "span", {}, q.impact)) : null,
            q.recommendation ? createEl(ctx.doc, "div", { class: "ss-kv-row" }, createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.roadmap.recommendation")}:`), createEl(ctx.doc, "span", {}, q.recommendation)) : null,
          )),
      ),
    );
  }
  if (view.body.dependencies.length > 0) {
    root.appendChild(renderSection(ctx.doc, t(ctx, "view.roadmap.dependencies"), [renderStringList(ctx.doc, view.body.dependencies)]));
  }
  if (view.body.risks.length > 0) {
    root.appendChild(renderSection(ctx.doc, t(ctx, "view.roadmap.risks"), [renderStringList(ctx.doc, view.body.risks)]));
  }
  if (view.body.notes.length > 0) {
    root.appendChild(renderSection(ctx.doc, t(ctx, "view.roadmap.notes"), [renderStringList(ctx.doc, view.body.notes)]));
  }
  if (view.body.details !== undefined) {
    root.appendChild(renderSection(ctx.doc, t(ctx, "view.roadmap.details"), [createEl(ctx.doc, "p", { class: "ss-para" }, view.body.details)]));
  }
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderPlannedChange(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = plannedChangeView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "planned_change" });
  root.appendChild(
    createEl(
      ctx.doc,
      "div",
      { class: "ss-title-row" },
      createEl(ctx.doc, "h2", { class: "ss-title" }, view.body.id ?? ctx.path),
      statusBadge(ctx.doc, view.body.status),
    ),
  );
  if (view.body.milestone !== undefined) {
    const target = resolveMilestoneTarget(ctx.documents, view.body.milestone);
    root.appendChild(
      createEl(
        ctx.doc,
        "div",
        { class: "ss-row-inline" },
        createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.roadmap.owningMilestone")}:`),
        renderLinkOrText(ctx, view.body.milestone, target?.path),
      ),
    );
  }
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  if (view.body.summary !== undefined) {
    root.appendChild(renderSection(ctx.doc, t(ctx, "view.roadmap.summary"), [createEl(ctx.doc, "p", { class: "ss-para" }, view.body.summary)]));
  }
  if (view.body.details !== undefined) {
    root.appendChild(renderSection(ctx.doc, t(ctx, "view.roadmap.details"), [createEl(ctx.doc, "p", { class: "ss-para" }, view.body.details)]));
  }
  if (view.body.dependsOn.length > 0) {
    const ul = createEl(ctx.doc, "ul", { class: "ss-list" });
    for (const depId of view.body.dependsOn) {
      const target = resolvePlannedChangeTarget(ctx.documents, depId);
      ul.appendChild(createEl(ctx.doc, "li", {}, renderLinkOrText(ctx, depId, target?.path, undefined, true)));
    }
    root.appendChild(renderSection(ctx.doc, t(ctx, "view.roadmap.dependsOn"), [ul]));
  }
  appendAdditional(ctx, root, view.additional);
  return root;
}

// ---------------------------------------------------------------------------
// Dedicated Spec & Scene Renderers

function renderMainSpec(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = specView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "main_spec" });
  root.appendChild(
    createEl(
      ctx.doc,
      "div",
      { class: "ss-title-row" },
      createEl(ctx.doc, "h2", { class: "ss-title" }, view.body.spec?.title ?? view.body.spec?.id ?? ctx.path),
      view.body.spec?.id !== undefined ? createEl(ctx.doc, "span", { class: "ss-badge ss-mono" }, view.body.spec.id) : null,
    ),
  );
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  root.appendChild(
    renderSection(
      ctx.doc,
      t(ctx, "view.spec.requirements"),
      view.body.requirements.map((req) => renderRequirementCard(ctx, req, view.body.spec?.id)),
      createEl(ctx.doc, "span", { class: "ss-badge" }, String(view.body.requirements.length)),
    ),
  );
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderSpecIndex(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = specIndexView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "spec_index" });
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  for (const group of view.body.groups) {
    root.appendChild(
      renderSection(
        ctx.doc,
        group.area,
        group.specs.map((entry) => {
          const target = resolveDocPath(ctx.documents, entry.path);
          return createEl(
            ctx.doc,
            "div",
            { class: "ss-card" },
            createEl(
              ctx.doc,
              "div",
              { class: "ss-card-head" },
              renderLinkOrText(ctx, entry.title ?? entry.id, target?.path),
              createEl(ctx.doc, "span", { class: "ss-badge ss-mono" }, entry.id),
            ),
            entry.path !== undefined ? createEl(ctx.doc, "div", { class: "ss-subtitle" }, entry.path) : null,
          );
        }),
        createEl(ctx.doc, "span", { class: "ss-badge" }, String(group.specs.length)),
      ),
    );
  }
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderScene(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = sceneView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "scene" });
  root.appendChild(
    createEl(
      ctx.doc,
      "div",
      { class: "ss-title-row" },
      createEl(ctx.doc, "h2", { class: "ss-title" }, view.body.scene?.title ?? view.body.scene?.id ?? ctx.path),
      view.body.area !== undefined ? createEl(ctx.doc, "span", { class: "ss-badge ss-badge-accent" }, view.body.area) : null,
      statusBadge(ctx.doc, view.body.status),
    ),
  );
  if (view.body.scene?.id !== undefined) {
    root.appendChild(createEl(ctx.doc, "p", { class: "ss-subtitle" }, view.body.scene.id));
  }
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  if (view.body.actors.length > 0) {
    root.appendChild(
      renderSection(
        ctx.doc,
        t(ctx, "view.scene.actors"),
        view.body.actors.map((actor) =>
          createEl(
            ctx.doc,
            "div",
            { class: "ss-card" },
            createEl(ctx.doc, "strong", {}, actor.name),
            actor.role !== undefined ? createEl(ctx.doc, "p", { class: "ss-para" }, actor.role) : null,
          )),
      ),
    );
  }
  if (view.body.preconditions.length > 0) {
    root.appendChild(renderSection(ctx.doc, t(ctx, "view.scene.preconditions"), [renderStringList(ctx.doc, view.body.preconditions)]));
  }
  if (view.body.mainFlow.length > 0) {
    root.appendChild(
      renderSection(
        ctx.doc,
        t(ctx, "view.scene.mainFlow"),
        view.body.mainFlow.map((step) => renderSceneStepCard(ctx, step)),
        createEl(ctx.doc, "span", { class: "ss-badge" }, String(view.body.mainFlow.length)),
      ),
    );
  }
  if (view.body.exceptionFlows.length > 0) {
    root.appendChild(
      renderSection(
        ctx.doc,
        t(ctx, "view.scene.exceptionFlows"),
        view.body.exceptionFlows.map((flow) =>
          createEl(
            ctx.doc,
            "div",
            { class: "ss-section" },
            createEl(ctx.doc, "div", { class: "ss-card-head" }, createEl(ctx.doc, "strong", { class: "ss-mono" }, flow.id)),
            flow.trigger !== undefined
              ? createEl(ctx.doc, "div", { class: "ss-kv-row" }, createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.scene.trigger")}:`), createEl(ctx.doc, "span", {}, flow.trigger))
              : null,
            ...flow.steps.map((step) => renderSceneStepCard(ctx, step)),
          )),
      ),
    );
  }
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderScenesIndex(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = scenesIndexView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "scenes_index" });
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  for (const group of view.body.groups) {
    root.appendChild(
      renderSection(
        ctx.doc,
        group.area,
        group.scenes.map((entry) => {
          const target = resolveDocPath(ctx.documents, entry.path);
          return createEl(
            ctx.doc,
            "div",
            { class: "ss-card" },
            createEl(
              ctx.doc,
              "div",
              { class: "ss-card-head" },
              renderLinkOrText(ctx, entry.title ?? entry.id, target?.path),
              statusBadge(ctx.doc, entry.status),
            ),
            entry.path !== undefined ? createEl(ctx.doc, "div", { class: "ss-subtitle" }, entry.path) : null,
          );
        }),
        createEl(ctx.doc, "span", { class: "ss-badge" }, String(group.scenes.length)),
      ),
    );
  }
  appendAdditional(ctx, root, view.additional);
  return root;
}

// ---------------------------------------------------------------------------
// Dedicated Project Context Renderers

function renderConfig(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = configView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "workflow_config" });
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  if (view.body.preferredHumanLanguage !== undefined) {
    root.appendChild(
      renderSection(ctx.doc, t(ctx, "view.config.language"), [createEl(ctx.doc, "span", { class: "ss-badge ss-badge-accent" }, view.body.preferredHumanLanguage)]),
    );
  }
  if (view.body.context !== undefined) {
    root.appendChild(renderSection(ctx.doc, t(ctx, "view.config.context"), [createEl(ctx.doc, "p", { class: "ss-para" }, view.body.context)]));
  }
  if (view.body.ruleGroups.length > 0) {
    root.appendChild(
      renderSection(
        ctx.doc,
        t(ctx, "view.config.rules"),
        view.body.ruleGroups.map((group) =>
          createEl(
            ctx.doc,
            "div",
            { class: "ss-card" },
            createEl(ctx.doc, "strong", { class: "ss-mono" }, group.category),
            renderStringList(ctx.doc, group.entries),
          )),
      ),
    );
  }
  if (view.body.evidence.length > 0) {
    root.appendChild(
      renderSection(
        ctx.doc,
        t(ctx, "view.config.reviewEvidence"),
        view.body.evidence.map((ev) =>
          createEl(
            ctx.doc,
            "div",
            { class: "ss-card" },
            createEl(
              ctx.doc,
              "div",
              { class: "ss-card-head" },
              createEl(ctx.doc, "strong", { class: "ss-mono" }, ev.name),
              ev.method !== undefined ? createEl(ctx.doc, "span", { class: "ss-badge" }, ev.method) : null,
            ),
            ev.command !== undefined ? createEl(ctx.doc, "code", { class: "ss-code" }, ev.command) : null,
            ev.meaning !== undefined ? createEl(ctx.doc, "p", { class: "ss-para" }, ev.meaning) : null,
            ev.coverage !== undefined
              ? createEl(
                ctx.doc,
                "div",
                { class: "ss-kv-row" },
                createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.config.coverage")}:`),
                createEl(
                  ctx.doc,
                  "span",
                  { class: "ss-badge ss-badge-accent" },
                  `${ev.coverage.metric ?? "line"} >= ${ev.coverage.threshold ?? "?"}%`,
                ),
              )
              : null,
          )),
      ),
    );
  }
  if (view.body.maintenanceChecks.length > 0) {
    const ul = createEl(ctx.doc, "ul", { class: "ss-list" });
    for (const check of view.body.maintenanceChecks) {
      const label = check.text ?? check.fields.map((f) => `${f.key}=${f.text}`).join(", ");
      ul.appendChild(createEl(ctx.doc, "li", {}, label));
    }
    root.appendChild(renderSection(ctx.doc, t(ctx, "view.config.maintenance"), [ul]));
  }
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderArchitecture(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = architectureView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "architecture" });
  root.appendChild(createEl(ctx.doc, "h2", { class: "ss-title" }, view.body.identity?.title ?? view.body.identity?.id ?? ctx.path));
  if (view.body.identity?.description !== undefined) {
    root.appendChild(createEl(ctx.doc, "p", { class: "ss-para" }, view.body.identity.description));
  }
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  if (view.body.components.length > 0) {
    root.appendChild(
      renderSection(
        ctx.doc,
        t(ctx, "view.arch.components"),
        view.body.components.map((comp) =>
          createEl(
            ctx.doc,
            "div",
            { class: "ss-card" },
            createEl(ctx.doc, "div", { class: "ss-card-head" }, createEl(ctx.doc, "strong", {}, comp.title ?? comp.id), createEl(ctx.doc, "span", { class: "ss-badge ss-mono" }, comp.id)),
            comp.responsibility !== undefined ? createEl(ctx.doc, "p", { class: "ss-para" }, comp.responsibility) : null,
            comp.boundaries.length > 0 ? createEl(ctx.doc, "div", {}, createEl(ctx.doc, "div", { class: "ss-kv-key" }, t(ctx, "view.arch.boundaries")), renderStringList(ctx.doc, comp.boundaries)) : null,
            comp.dependsOn.length > 0 ? createEl(ctx.doc, "div", { class: "ss-kv-row" }, createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.arch.dependsOn")}:`), createEl(ctx.doc, "span", { class: "ss-mono" }, comp.dependsOn.join(", "))) : null,
            comp.implementation.length > 0 ? createEl(ctx.doc, "div", {}, createEl(ctx.doc, "div", { class: "ss-kv-key" }, t(ctx, "view.arch.implementation")), renderStringList(ctx.doc, comp.implementation)) : null,
          )),
      ),
    );
  }
  if (view.body.dataFlows.length > 0) {
    root.appendChild(
      renderSection(
        ctx.doc,
        t(ctx, "view.arch.dataFlows"),
        view.body.dataFlows.map((flow) =>
          createEl(
            ctx.doc,
            "div",
            { class: "ss-card" },
            createEl(ctx.doc, "strong", {}, flow.title ?? flow.id),
            flow.trigger !== undefined ? createEl(ctx.doc, "div", { class: "ss-kv-row" }, createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.scene.trigger")}:`), createEl(ctx.doc, "span", {}, flow.trigger)) : null,
            flow.steps.length > 0 ? renderStringList(ctx.doc, flow.steps) : null,
          )),
      ),
    );
  }
  if (view.body.decisions.length > 0) {
    root.appendChild(
      renderSection(
        ctx.doc,
        t(ctx, "view.arch.decisions"),
        view.body.decisions.map((dec) =>
          createEl(
            ctx.doc,
            "div",
            { class: "ss-card" },
            createEl(ctx.doc, "div", { class: "ss-card-head" }, createEl(ctx.doc, "strong", {}, dec.title ?? dec.id), statusBadge(ctx.doc, dec.status)),
            dec.statement !== undefined ? createEl(ctx.doc, "p", { class: "ss-para" }, dec.statement) : null,
            dec.rationale !== undefined ? createEl(ctx.doc, "p", { class: "ss-para ss-muted" }, dec.rationale) : null,
          )),
      ),
    );
  }
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderTechStandard(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = techStandardView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "main_tech" });
  root.appendChild(
    createEl(
      ctx.doc,
      "div",
      { class: "ss-title-row" },
      createEl(ctx.doc, "h2", { class: "ss-title" }, view.body.identity?.title ?? view.body.identity?.id ?? ctx.path),
      view.body.category !== undefined ? createEl(ctx.doc, "span", { class: "ss-badge ss-badge-accent" }, view.body.category) : null,
    ),
  );
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  root.appendChild(
    renderSection(
      ctx.doc,
      t(ctx, "view.tech.rules"),
      view.body.rules.map((rule) => renderTechRuleCard(ctx, rule)),
      createEl(ctx.doc, "span", { class: "ss-badge" }, String(view.body.rules.length)),
    ),
  );
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderTechIndex(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = techIndexView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "tech_index" });
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  root.appendChild(
    renderSection(
      ctx.doc,
      t(ctx, "view.tech.standards"),
      view.body.standards.map((entry) => {
        const target = resolveDocPath(ctx.documents, entry.path);
        return createEl(
          ctx.doc,
          "div",
          { class: "ss-card" },
          createEl(
            ctx.doc,
            "div",
            { class: "ss-card-head" },
            renderLinkOrText(ctx, entry.title ?? entry.id, target?.path),
            entry.category !== undefined ? createEl(ctx.doc, "span", { class: "ss-badge ss-badge-accent" }, entry.category) : null,
          ),
          entry.path !== undefined ? createEl(ctx.doc, "div", { class: "ss-subtitle" }, entry.path) : null,
        );
      }),
      createEl(ctx.doc, "span", { class: "ss-badge" }, String(view.body.standards.length)),
    ),
  );
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderLesson(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = lessonView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "lesson" });
  root.appendChild(
    createEl(
      ctx.doc,
      "div",
      { class: "ss-title-row" },
      createEl(ctx.doc, "h2", { class: "ss-title" }, view.body.identity?.title ?? view.body.identity?.id ?? ctx.path),
      view.body.category !== undefined ? createEl(ctx.doc, "span", { class: "ss-badge ss-badge-accent" }, view.body.category) : null,
      statusBadge(ctx.doc, view.body.status),
    ),
  );
  if (view.body.status === "obsolete" || view.body.obsoletedReason !== undefined) {
    root.appendChild(
      createEl(
        ctx.doc,
        "div",
        { class: "ss-warn-box", "data-lesson-obsolete": "true" },
        `${t(ctx, "view.lesson.obsoleted")}${view.body.obsoletedReason ? `: ${view.body.obsoletedReason}` : ""}${view.body.obsoletedAt ? ` (${view.body.obsoletedAt})` : ""}`,
      ),
    );
  }
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  if (view.body.context !== undefined) root.appendChild(renderSection(ctx.doc, t(ctx, "view.lesson.context"), [createEl(ctx.doc, "p", { class: "ss-para" }, view.body.context)]));
  if (view.body.observation !== undefined) root.appendChild(renderSection(ctx.doc, t(ctx, "view.lesson.observation"), [createEl(ctx.doc, "p", { class: "ss-para" }, view.body.observation)]));
  if (view.body.takeaway !== undefined) root.appendChild(renderSection(ctx.doc, t(ctx, "view.lesson.takeaway"), [createEl(ctx.doc, "p", { class: "ss-para" }, view.body.takeaway)]));
  if (view.body.appliesWhen !== undefined) root.appendChild(renderSection(ctx.doc, t(ctx, "view.lesson.appliesWhen"), [createEl(ctx.doc, "p", { class: "ss-para" }, view.body.appliesWhen)]));
  if (view.body.promotedTo !== undefined) {
    root.appendChild(
      renderSection(ctx.doc, t(ctx, "view.lesson.promotedTo"), [
        createEl(ctx.doc, "span", { class: "ss-mono" }, `${view.body.promotedTo.standard ?? ""}:${view.body.promotedTo.rule ?? ""}`),
      ]),
    );
  }
  if (view.body.occurrences.length > 0) {
    root.appendChild(
      renderSection(
        ctx.doc,
        t(ctx, "view.lesson.occurrences"),
        view.body.occurrences.map((occ) =>
          createEl(
            ctx.doc,
            "div",
            { class: "ss-card" },
            createEl(ctx.doc, "div", { class: "ss-card-head" }, createEl(ctx.doc, "strong", { class: "ss-mono" }, occ.origin), occ.date ? createEl(ctx.doc, "span", { class: "ss-badge" }, occ.date) : null),
            occ.evidence !== undefined ? createEl(ctx.doc, "p", { class: "ss-para ss-muted" }, occ.evidence) : null,
          )),
        createEl(ctx.doc, "span", { class: "ss-badge" }, String(view.body.occurrences.length)),
      ),
    );
  }
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderLessonsIndex(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = lessonsIndexView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "lessons_index" });
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  for (const cat of view.body.categories) {
    root.appendChild(
      renderSection(
        ctx.doc,
        cat.category,
        cat.lessons.map((entry) => {
          const target = resolveDocPath(ctx.documents, entry.path);
          return createEl(
            ctx.doc,
            "div",
            { class: "ss-card" },
            createEl(
              ctx.doc,
              "div",
              { class: "ss-card-head" },
              renderLinkOrText(ctx, entry.title ?? entry.id, target?.path),
              statusBadge(ctx.doc, entry.status),
              entry.occurrences !== undefined ? createEl(ctx.doc, "span", { class: "ss-badge" }, `×${entry.occurrences}`) : null,
            ),
          );
        }),
        createEl(ctx.doc, "span", { class: "ss-badge" }, String(cat.lessons.length)),
      ),
    );
  }
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderSop(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = sopView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "sop" });
  root.appendChild(
    createEl(
      ctx.doc,
      "div",
      { class: "ss-title-row" },
      createEl(ctx.doc, "h2", { class: "ss-title" }, view.body.identity?.title ?? view.body.identity?.id ?? ctx.path),
      view.body.category !== undefined ? createEl(ctx.doc, "span", { class: "ss-badge ss-badge-accent" }, view.body.category) : null,
      statusBadge(ctx.doc, view.body.status),
    ),
  );
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  if (view.body.purpose !== undefined) root.appendChild(renderSection(ctx.doc, t(ctx, "view.sop.purpose"), [createEl(ctx.doc, "p", { class: "ss-para" }, view.body.purpose)]));
  if (view.body.trigger !== undefined) root.appendChild(renderSection(ctx.doc, t(ctx, "view.sop.trigger"), [createEl(ctx.doc, "p", { class: "ss-para" }, view.body.trigger)]));
  if (view.body.roles.length > 0) {
    root.appendChild(
      renderSection(
        ctx.doc,
        t(ctx, "view.sop.roles"),
        view.body.roles.map((r) => createEl(ctx.doc, "div", { class: "ss-card" }, createEl(ctx.doc, "strong", {}, r.name ?? r.id), r.responsibility ? createEl(ctx.doc, "p", { class: "ss-para" }, r.responsibility) : null)),
      ),
    );
  }
  if (view.body.prerequisites.length > 0) root.appendChild(renderSection(ctx.doc, t(ctx, "view.sop.prerequisites"), [renderStringList(ctx.doc, view.body.prerequisites)]));
  if (view.body.steps.length > 0) {
    root.appendChild(
      renderSection(
        ctx.doc,
        t(ctx, "view.sop.steps"),
        view.body.steps.map((step) =>
          createEl(
            ctx.doc,
            "div",
            { class: "ss-card" },
            createEl(
              ctx.doc,
              "div",
              { class: "ss-card-head" },
              step.order !== undefined ? createEl(ctx.doc, "span", { class: "ss-badge ss-badge-accent" }, `#${step.order}`) : null,
              createEl(ctx.doc, "strong", { class: "ss-mono" }, step.id),
              step.actor !== undefined ? createEl(ctx.doc, "span", { class: "ss-badge" }, step.actor) : null,
            ),
            step.action !== undefined ? createEl(ctx.doc, "p", { class: "ss-para" }, step.action) : null,
            step.expectedResult !== undefined
              ? createEl(ctx.doc, "div", { class: "ss-kv-row" }, createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${t(ctx, "view.sop.expectedResult")}:`), createEl(ctx.doc, "span", {}, step.expectedResult))
              : null,
          )),
      ),
    );
  }
  if (view.body.exceptions.length > 0) {
    root.appendChild(
      renderSection(
        ctx.doc,
        t(ctx, "view.sop.exceptions"),
        view.body.exceptions.map((ex) => createEl(ctx.doc, "div", { class: "ss-card" }, ex.condition ? createEl(ctx.doc, "strong", {}, ex.condition) : null, ex.handling ? createEl(ctx.doc, "p", { class: "ss-para" }, ex.handling) : null)),
      ),
    );
  }
  if (view.body.successCriteria.length > 0) root.appendChild(renderSection(ctx.doc, t(ctx, "view.sop.successCriteria"), [renderStringList(ctx.doc, view.body.successCriteria)]));
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderSopCategory(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = sopCategoryView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "sop_category" });
  root.appendChild(createEl(ctx.doc, "h2", { class: "ss-title" }, view.body.identity?.title ?? view.body.identity?.id ?? ctx.path));
  if (view.body.identity?.description !== undefined) root.appendChild(createEl(ctx.doc, "p", { class: "ss-para" }, view.body.identity.description));
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  if (view.body.questions.length > 0) {
    root.appendChild(
      renderSection(
        ctx.doc,
        t(ctx, "view.sop.categoryQuestions"),
        view.body.questions.map((q) =>
          createEl(
            ctx.doc,
            "div",
            { class: "ss-card" },
            createEl(ctx.doc, "div", { class: "ss-card-head" }, createEl(ctx.doc, "strong", { class: "ss-mono" }, q.id), q.required ? createEl(ctx.doc, "span", { class: "ss-badge ss-badge-danger" }, t(ctx, "view.sop.required")) : null),
            q.prompt !== undefined ? createEl(ctx.doc, "p", { class: "ss-para" }, q.prompt) : null,
          )),
      ),
    );
  }
  if (view.body.constraints !== undefined) {
    root.appendChild(
      renderSection(ctx.doc, t(ctx, "view.sop.constraints"), [
        view.body.constraints.minSteps !== undefined ? createEl(ctx.doc, "div", {}, `${t(ctx, "view.sop.minSteps")}: ${view.body.constraints.minSteps}`) : null,
        view.body.constraints.requiredSections.length > 0 ? renderStringList(ctx.doc, view.body.constraints.requiredSections) : null,
      ]),
    );
  }
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderSopsIndex(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = sopsIndexView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "sops_index" });
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  root.appendChild(
    renderSection(
      ctx.doc,
      t(ctx, "view.sop.indexList"),
      view.body.sops.map((entry) => {
        const target = resolveDocPath(ctx.documents, entry.path);
        return createEl(
          ctx.doc,
          "div",
          { class: "ss-card" },
          createEl(
            ctx.doc,
            "div",
            { class: "ss-card-head" },
            renderLinkOrText(ctx, entry.title ?? entry.id, target?.path),
            entry.category !== undefined ? createEl(ctx.doc, "span", { class: "ss-badge ss-badge-accent" }, entry.category) : null,
            statusBadge(ctx.doc, entry.status),
          ),
        );
      }),
      createEl(ctx.doc, "span", { class: "ss-badge" }, String(view.body.sops.length)),
    ),
  );
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderTokenTree(doc: DomLikeDocument, nodes: readonly DesignTokenNode[]): DomLikeElement {
  const ul = createEl(doc, "ul", { class: "ss-list" });
  for (const node of nodes) {
    if (node.value !== undefined) {
      ul.appendChild(createEl(doc, "li", {}, createEl(doc, "span", { class: "ss-mono ss-kv-key" }, `${node.name}: `), createEl(doc, "code", { class: "ss-code" }, node.value)));
    } else {
      ul.appendChild(createEl(doc, "li", {}, createEl(doc, "strong", { class: "ss-mono" }, node.name), renderTokenTree(doc, node.children)));
    }
  }
  return ul;
}

function renderDesignSystem(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = designSystemView(data);
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "design_system" });
  root.appendChild(createEl(ctx.doc, "h2", { class: "ss-title" }, view.body.identity?.title ?? view.body.identity?.id ?? ctx.path));
  if (view.body.identity?.description !== undefined) root.appendChild(createEl(ctx.doc, "p", { class: "ss-para" }, view.body.identity.description));
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  if (view.body.tokenFamilies.length > 0) {
    root.appendChild(
      renderSection(
        ctx.doc,
        t(ctx, "view.ds.tokens"),
        view.body.tokenFamilies.map((fam) => createEl(ctx.doc, "div", { class: "ss-card" }, createEl(ctx.doc, "strong", { class: "ss-mono" }, fam.family), renderTokenTree(ctx.doc, fam.nodes))),
      ),
    );
  }
  if (view.body.components.length > 0) {
    root.appendChild(
      renderSection(
        ctx.doc,
        t(ctx, "view.ds.components"),
        view.body.components.map((comp) =>
          createEl(
            ctx.doc,
            "div",
            { class: "ss-card" },
            createEl(ctx.doc, "strong", {}, comp.title ?? comp.id),
            comp.description !== undefined ? createEl(ctx.doc, "p", { class: "ss-para" }, comp.description) : null,
            comp.tokenRefs.length > 0
              ? createEl(ctx.doc, "div", { class: "ss-facts" }, ...comp.tokenRefs.map((ref) => createEl(ctx.doc, "span", { class: "ss-fact ss-mono" }, `${ref.key}: ${ref.value}`)))
              : null,
          )),
      ),
    );
  }
  if (view.body.guidance !== undefined) {
    const items: DomChild[] = [];
    if (view.body.guidance.overview !== undefined) items.push(createEl(ctx.doc, "p", { class: "ss-para" }, view.body.guidance.overview));
    if (view.body.guidance.do.length > 0 || view.body.guidance.dont.length > 0) {
      items.push(
        createEl(
          ctx.doc,
          "div",
          { class: "ss-grid-2" },
          renderSection(ctx.doc, t(ctx, "view.ds.do"), [renderStringList(ctx.doc, view.body.guidance.do)]),
          renderSection(ctx.doc, t(ctx, "view.ds.dont"), [renderStringList(ctx.doc, view.body.guidance.dont)]),
        ),
      );
    }
    root.appendChild(renderSection(ctx.doc, t(ctx, "view.ds.guidance"), items));
  }
  appendAdditional(ctx, root, view.additional);
  return root;
}

function renderEvidence(ctx: RenderDocContext, data: unknown): DomLikeElement {
  const view = evidenceView(data);
  const body = view.body;
  const root = createEl(ctx.doc, "div", { class: "ss-doc-inner", "data-renderer": "change_evidence" });
  const passed = body.exitStatus === "0" && body.treeChangedDuringRun !== "true";
  root.appendChild(
    createEl(
      ctx.doc,
      "div",
      { class: "ss-title-row" },
      createEl(ctx.doc, "h2", { class: "ss-title" }, t(ctx, "view.evidence.title")),
      createEl(
        ctx.doc,
        "span",
        { class: passed ? "ss-badge ss-badge-accent" : "ss-badge", "data-evidence-passed": String(passed) },
        t(ctx, passed ? "view.evidence.passed" : "view.evidence.failed"),
      ),
    ),
  );
  const facts = renderHeaderFacts(ctx.doc, view.header);
  if (facts !== null) root.appendChild(facts);
  if (body.treeChangedDuringRun === "true") {
    root.appendChild(createEl(ctx.doc, "div", { class: "ss-warn-box" }, t(ctx, "view.evidence.unstable")));
  }
  const row = (label: string, value: string | undefined, mono = false): DomLikeElement | null => value === undefined
    ? null
    : createEl(
      ctx.doc,
      "div",
      { class: "ss-kv-row" },
      createEl(ctx.doc, "span", { class: "ss-kv-key" }, `${label}:`),
      createEl(ctx.doc, "span", mono ? { class: "ss-mono" } : {}, value),
    );
  const runRows = [
    row(t(ctx, "view.evidence.command"), body.command, true),
    row(t(ctx, "view.evidence.exitStatus"), body.exitStatus, true),
    row(t(ctx, "view.evidence.started"), body.startedAt),
    row(t(ctx, "view.evidence.finished"), body.finishedAt),
    row(t(ctx, "view.evidence.log"), body.logPath, true),
  ].filter((entry): entry is DomLikeElement => entry !== null);
  if (runRows.length > 0) root.appendChild(renderSection(ctx.doc, t(ctx, "view.evidence.title"), runRows));
  if (body.fingerprint !== undefined) {
    const fingerprintRows: DomLikeElement[] = [
      row(body.fingerprint.method ?? t(ctx, "view.evidence.digest"), body.fingerprint.digest, true),
    ].filter((entry): entry is DomLikeElement => entry !== null);
    if (body.fingerprint.excludes.length > 0) {
      fingerprintRows.push(row(t(ctx, "view.evidence.excludes"), body.fingerprint.excludes.join(", "), true) as DomLikeElement);
    }
    root.appendChild(renderSection(ctx.doc, t(ctx, "view.evidence.fingerprint"), fingerprintRows));
  }
  appendAdditional(ctx, root, view.additional);
  return root;
}

// ---------------------------------------------------------------------------
// Public entry points

export function renderDedicatedOrGeneric(
  ctx: RenderDocContext,
  data: unknown,
  artifactType: string | undefined,
): DomLikeElement {
  switch (artifactType) {
    case "change_proposal":
      return renderProposal(ctx, data);
    case "change_design":
      return renderDesign(ctx, data);
    case "task_list":
      return renderTasks(ctx, data);
    case "question_list":
      return renderQuestions(ctx, data);
    case "change_evidence":
      return renderEvidence(ctx, data);
    case "delta_spec":
      return renderDeltaSpec(ctx, data);
    case "delta_scene":
      return renderDeltaScene(ctx, data);
    case "delta_tech":
      return renderDeltaTech(ctx, data);
    case "roadmap_index":
      return renderRoadmapIndex(ctx, data);
    case "roadmap_milestone":
      return renderMilestone(ctx, data);
    case "planned_change":
      return renderPlannedChange(ctx, data);
    case "main_spec":
      return renderMainSpec(ctx, data);
    case "spec_index":
      return renderSpecIndex(ctx, data);
    case "scene":
      return renderScene(ctx, data);
    case "scenes_index":
      return renderScenesIndex(ctx, data);
    case "workflow_config":
      return renderConfig(ctx, data);
    case "architecture":
      return renderArchitecture(ctx, data);
    case "main_tech":
      return renderTechStandard(ctx, data);
    case "tech_index":
      return renderTechIndex(ctx, data);
    case "lesson":
      return renderLesson(ctx, data);
    case "lessons_index":
      return renderLessonsIndex(ctx, data);
    case "sop":
      return renderSop(ctx, data);
    case "sop_category":
      return renderSopCategory(ctx, data);
    case "sops_index":
      return renderSopsIndex(ctx, data);
    case "design_system":
      return renderDesignSystem(ctx, data);
    default:
      return renderGenericDocument(ctx, data);
  }
}

export function renderSourceView(doc: DomLikeDocument, raw: string, errorLine?: number): DomLikeElement {
  const pre = createEl(doc, "div", { class: "ss-source", "data-renderer": "source" });
  for (const line of highlightYaml(raw)) {
    const row = createEl(
      doc,
      "div",
      { class: "ss-src-line", ...(errorLine === line.lineNumber ? { "data-error-line": "true" } : {}) },
      createEl(doc, "span", { class: "ss-src-ln" }, String(line.lineNumber)),
    );
    const code = createEl(doc, "span", {});
    for (const token of line.tokens) {
      code.appendChild(
        token.kind === "plain"
          ? doc.createTextNode(token.text)
          : createEl(doc, "span", { class: `ss-tok-${token.kind}` }, token.text),
      );
    }
    row.appendChild(code);
    pre.appendChild(row);
  }
  return pre;
}

export function renderParseErrorView(doc: DomLikeDocument, error: LocatedParseError, locale: LocaleCode): DomLikeElement {
  return createEl(
    doc,
    "div",
    { class: "ss-doc-inner", "data-renderer": "parse-error" },
    createEl(
      doc,
      "div",
      { class: "ss-error-box" },
      createEl(doc, "strong", {}, translate(locale, "panel.doc.parseError.title")),
      createEl(doc, "div", { class: "ss-badge ss-badge-danger" }, translate(locale, "panel.doc.parseError.location", { line: error.line, column: error.column })),
      createEl(doc, "p", { class: "ss-para ss-mono" }, error.message),
    ),
    renderSection(doc, translate(locale, "panel.doc.parseError.raw"), [renderSourceView(doc, error.raw, error.line)]),
  );
}

export function renderReadErrorView(doc: DomLikeDocument, error: ReadError, locale: LocaleCode): DomLikeElement {
  return createEl(
    doc,
    "div",
    { class: "ss-doc-inner", "data-renderer": "read-error" },
    createEl(
      doc,
      "div",
      { class: "ss-error-box" },
      createEl(doc, "strong", {}, translate(locale, "panel.doc.readError")),
      createEl(doc, "span", { class: "ss-badge ss-badge-danger ss-mono" }, error.code),
      error.message !== undefined ? createEl(doc, "p", { class: "ss-para" }, error.message) : null,
    ),
  );
}
