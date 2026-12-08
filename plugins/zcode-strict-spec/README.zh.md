# zcode-strict-spec

[English](README.md)

面向 `strict-spec-driven` 工作区（`.strict-spec-driven/`）的 ZCode 只读文档查看面板插件（MCP Apps）。

## 主要功能

- **10 类制品可折叠文档树**：按固定顺序展示当前工作区存在的全部制品族——`config`、`architecture`、`roadmap`、`changes`、`scenes`、`specs`、`tech`、`lessons`、`sops`、`design-system`；不存在的族自动省略，归档分组默认折叠且按需加载，里程碑与计划变更显示声明状态徽标，活跃变更显示任务完成度（已完成/总数），支持目录截断提示与完整键盘/鼠标导航。
- **24 类严格制品专属只读视图**：
  - 变更与 Delta：`change_proposal`、`change_design`、`task_list`、`question_list`、`change_evidence`、`delta_spec`、`delta_scene`、`delta_tech`（同时支持活跃与归档变更）。
  - 路线图：`roadmap_index`（按里程碑声明 `order` 排序）、`roadmap_milestone`（含可点击的所属计划变更列表，归档里程碑按需解析归档计划变更）与 `planned_change`（含可点击的 `depends_on` 跳转及未解析标记）。
  - 规范与场景：`main_spec`（高亮 `MUST`/`SHOULD`/`MAY` 强度、场景步骤与稳定需求锚点）、`spec_index`、`scene`（参与者、前置条件、有序主流程、异常流程、步骤覆盖链接直达规范需求锚点、免覆盖原因、未覆盖告警、未解析标记）与 `scenes_index`。
  - 项目上下文：`workflow_config`、`architecture`、`main_tech`、`tech_index`、`lesson`、`lessons_index`、`sop`、`sop_category`、`sops_index` 与 `design_system`。
- **通用视图、附加字段与源码切换**：未知类型走通用结构视图；专属视图未覆盖的顶层字段追加到「附加字段」区；每篇文档均支持在「结构视图」与「YAML 源码」高亮视图之间一键切换。
- **只读与安全保障**：服务端严格只读，不跟随符号链接，路径严格限制在 `.strict-spec-driven/` 内；仅展示文件声明值（除基于声明状态汇总的任务完成度）；坏文档显示带 1-based 行列位置的解析错误和原文；支持无工作区空态提示、手动刷新、路径切换（及 `userConfig.workspaceRoot` 固定目录）、跟随 ZCode 明暗主题与中/英文切换。
- **轻量 Agent 只读联动**：提供 `open_viewer`、`show_in_viewer`、`get_view` 以及 `workspace_status`、`workspace_tree`、`read_document` 工具和 1 个轻量技能 `strict-spec-viewer`；不捆绑全套工作流技能与内置 CLI。

## 在 ZCode 中通过本地开发市场安装

1. 在 ZCode 中打开 **插件市场 → 添加 → 添加插件市场**。
2. 粘贴本仓库 `plugins` 目录的绝对路径（其下包含 `marketplace.json`）并点击 **添加**。
3. 在 **个人** 列表中找到对应本地市场，点击安装 **Strict 文档（zcode-strict-spec）**。
4. 在包含 `.strict-spec-driven/` 的项目中，点击左侧主导航栏常驻的 **Strict 文档** 按钮，或在会话中让 Agent 打开右侧 **Strict 文档** 面板即可使用；切换不同项目时会自动定位当前项目的 `.strict-spec-driven/`。

## 本地构建与冒烟测试

```sh
cd plugins/zcode-strict-spec
bun install
bun run lint
bun run build
bun run smoke
```
