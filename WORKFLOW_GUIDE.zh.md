# 工作流指南：路线图、变更与缺陷修复

本文说明 AI 智能体如何在路线图、普通规范变更和缺陷修复之间做选择，以及三者如何衔接。细节见
[ROADMAP_GUIDE.zh.md](ROADMAP_GUIDE.zh.md) 和 [QUICKSTART.zh.md](QUICKSTART.zh.md)；本文只负责路由。

## 三者各一句话

- **路线图（roadmap）**——规划*多个*变更：里程碑下挂计划变更，带顺序和依赖。它本身从不实现任何东西。
- **变更（change）**——唯一的实现单元：`.strict-spec-driven/changes/` 下的一个目录，经过提议、执行、审查、归档。严格项目里的每一处代码改动都经过一个变更。
- **缺陷修复（bugfix）**——收窄的变更：生命周期相同，但必须从已复现的缺陷出发，并用一个先失败、后通过的回归测试证明修复。

所以真正的执行单元只有一个：变更。路线图决定*下一个*做哪个变更；bugfix 是*执行*变更的一种更严格的方式。

## 选择入口

| 请求 | 从这里开始 |
|---|---|
| 粗略想法，范围或动机不清 | `/strict-spec-brainstorm` |
| 请求清楚、有完成标准 | `/strict-spec-propose`，或用 `/strict-spec-auto` 一路跑完 |
| 已知缺陷：有实际与预期行为，可复现 | `/strict-spec-bugfix` |
| 疑似缺陷但还无法复现 | `/strict-spec-brainstorm`（先收集证据） |
| 一个变更装不下的工作，或一串变更 | `/strict-roadmap-plan` |
| 有路线图的项目里问"下一步做什么" | `/strict-roadmap-recommend` |
| 为某个指名里程碑做的变更 | `/strict-spec-propose` 并指明里程碑 |
| 不涉及代码，只修正现行规范或技术标准 | `/strict-spec-specs` 或 `/strict-spec-tech` |

在变更和 bugfix 之间拿不准时：如果写不出能显示缺陷的失败测试或确定性命令，它就还不是 bugfix。

## 变更生命周期（所有路径共用）

```
propose / brainstorm / bugfix / roadmap-recommend
        → apply → review → archive（并提交）
```

- `/strict-spec-apply` 实现变更；变更带有可选的任务列表时按任务顺序推进。
- `/strict-spec-review` 先过 `verify` 就绪门禁，再基于证据审查代码，并要求完整回归通过。
- `/strict-spec-archive` 把 delta spec、delta tech、delta scene 合并进现行制品，对账路线图状态，把变更移入 `changes/archive/`，并只提交这一个变更。`git push` 始终等操作者确认。
- `/strict-spec-auto` 无人值守地跑完以上全部，只在需求问题和开放问题处停下；它会提交，但从不推送。
- 中途要调整范围，走 `/strict-spec-modify`，绝不直接改制品。

## 轻量档与完整档

每个变更都属于两档之一，在编写前用一个问题决定：是否有主规范需求或场景发生变化？

- **轻量档（light）**——没有：重构、工具、脚本、技能指导或仅涉及技术标准的变更，或者把行为恢复到规范已写明的样子的修复。用 `generate <change-name> proposal --lane light` 记录。它只需要 proposal；只有存在真实取舍或待决问题时才写 `design.yaml` 和 `questions.yaml`，也不会注入需求问题。
- **完整档（full）**——有，或拿不准：未记录档位时的默认值。会注入需求问题且必须回答，变更也要带 design。
- 轻量档变更一旦出现 delta spec 或 delta scene，`ready` 和 `verify` 就会阻断它，直到用 `generate <change-name> proposal --lane full` 升级；升级会把需求问题作为 open 条目注入，交给提需求的人回答。

## 路线图如何接到变更

1. `/strict-roadmap-plan` 编写里程碑及其计划变更；`/strict-roadmap-review` 把未完成的里程碑补充到可执行的程度。
2. `/strict-roadmap-recommend` 挑出第一个符合条件的计划变更（遵守顺序、依赖和暂停），把它脚手架成一个记录了路线图关联的普通变更，然后交给 `/strict-spec-auto`。若要指定某个里程碑，用 `/strict-spec-propose` 并指明它。
3. 该变更走共用生命周期。归档时会根据已归档的工作对账计划变更和里程碑的状态——无需手工改路线图。
4. 不属于新工作的状态变动——暂停、恢复、推迟、细化、移动、重开、归档、同步——走 `/strict-roadmap-transition`；里程碑排序走 `/strict-roadmap-reorder`。

recommend 停下（没有候选、里程碑需要细化、路线图有错）是一个答案而不是失败：报告阻塞原因；绝不用 `--allow-unrefined` 强行推进，那是人的决定。

## bugfix 的不同之处

- **先复现再修**：任何生产代码改动之前，必须已有失败测试或确定性命令；只读代码不算证据。
- **最小修复**：不夹带相邻的重构、改名或清理。
- **规范影响**：通常是一个 `MODIFIED` 需求，纠正被缺陷违反的契约（完整档）；把行为恢复到规范已写明的样子的修复属于轻量档。
- **证据**：针对性回归修复前失败、修复后通过，然后完整回归通过。
- **经验教训**：必须声明放过这个缺陷的漏洞是否值得记一条 lesson。

若发现 bugfix 其实需要新行为或设计决策，就停下，转到 `/strict-spec-brainstorm` 或 `/strict-spec-propose`。

## 所有路径都遵守的规则

- 完整档变更的需求问题——尤其是"哪些不能改"——要问提需求的人，绝不从仓库证据里代答。
- 严格 YAML 只通过对应的 CLI 命令写入。
- 只有 `verify` 通过、有直接审查证据、完整回归通过，才能归档。
- 没有操作者明确确认，绝不推送。
