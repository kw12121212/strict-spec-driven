---
name: strict-spec-viewer
description: Open, navigate, and inspect the read-only Strict Docs panel in ZCode for .strict-spec-driven/ workspaces using the zcode-strict-spec MCP viewer tools. Use when the user asks to open or point at a strict workflow document, check what they are currently viewing in the panel, or browse roadmap, changes, specs, scenes, standards, lessons, SOPs, or design-system files visually.
---

# strict-spec-viewer

This plugin provides the read-only **Strict Docs** side panel in ZCode and a focused set of read-only MCP tools for inspecting `.strict-spec-driven/` workspaces.

## Tools

- `workspace_status`: Check whether a `.strict-spec-driven/` directory exists for the active workspace (or configured `workspaceRoot`) and see the probed candidate trace.
- `workspace_tree`: List the present strict artifact families in canonical order (omitting absent families and keeping archive groups collapsed until expanded).
- `read_document`: Read and parse one document inside `.strict-spec-driven/` using YAML 1.2 core schema, returning structured data, raw source text, or a located parse error.
- `open_viewer`: Open the **Strict Docs** panel in ZCode, optionally focusing a workspace-relative `.strict-spec-driven/...` path and optional requirement anchor.
- `show_in_viewer`: Point the **Strict Docs** panel at a specific `.strict-spec-driven/...` document path (and optional requirement anchor and short note) whenever your answer refers to a concrete document or requirement.
- `get_view`: Check what the user is currently viewing in the **Strict Docs** panel (workspace root, document path, artifact type, anchor, and view mode). Call this first when the user refers to "this document", "here", or "what I have open".

## Constraints

- The panel and all viewer tools are strictly read-only and show declared field values as written in files (plus task completion counts summarized from declared task statuses).
- This plugin does not bundle the workflow authoring skills or CLI runtime; use your installed workflow skills and CLI separately whenever project artifacts need to be authored or validated.
