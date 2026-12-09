# 快速入门：strict-spec-driven

[English](QUICKSTART.md) | 中文

本指南将引导你从头安装严格工作流 Skills 并运行第一个完整的变更生命周期。

## 前置条件

- [Bun](https://bun.sh) — 运行时、包管理器和测试运行器
- Node.js（含 `npx`）— Agent Skills 安装程序所需

验证两者均可用：

```sh
bun --version
node --version
```

## 安装严格 Skills

克隆本仓库，然后注册严格 Skill 包，使 Claude Code 可以调用它们：

**全局安装**（在所有项目中可用）：
```sh
bash install.sh
```

该命令使用 `npx skills add <repo-dir>` 就地注册 Skill 包。源仓库必须保留在已注册的路径——安装不会复制文件。

**卸载：**
```sh
bash install.sh --uninstall
```

### 验证安装

安装后，严格 Skills 应在 Claude Code 中可用。你也可以直接验证 Skill 打包：

```sh
bun run build
bun run validate-skills
```

`validate-skills` 报告任何打包问题（缺失元数据、过时的命令引用、损坏的符号链接）。

## 配置 MCP 服务器

构建本仓库后，MCP 兼容客户端可以使用本地 stdio 服务器。配置客户端时需指定明确的项目根目录：

```json
{
  "mcpServers": {
    "strict-spec-driven": {
      "command": "node",
      "args": [
        "/path/to/strict-spec-driven/dist/scripts/strict-spec-driven-mcp.js",
        "--project",
        "/path/to/your/project"
      ]
    }
  }
}
```

启动服务器之前必须先有构建输出：

```sh
bun run build
```

MCP 客户端的示例用户请求：
- "检查此项目是否有严格工作流状态。" 预期工具：`check_workflow_state`。
- "读取变更 `my-change` 的提案。" 预期资源：`strict://changes/my-change/proposal`。
- "引导我审查 `my-change`。" 预期提示：`strict_review_change`，参数为 `{ "change": "my-change" }`。
- "归档 `my-change`。" 预期工具：`archive_change`，由于属于发布类操作且会变更工作流状态，需在宿主确认后执行。

MCP 服务器不替代 CLI 或 Skills。只读工具报告诊断信息而不修改文件。变更性工具如 `propose_change`、`mark_next_task_complete`、`roadmap_sync` 和 `archive_change` 应由 MCP 宿主在执行前展示为写入或发布类操作。

## 初始化新项目

导航到要使用严格工作流的项目目录，然后初始化 `.strict-spec-driven/` 脚手架：

**通过 Claude Code 斜杠命令：**
```
/strict-spec-init
```

**或直接通过 CLI：**
```sh
node /path/to/strict-spec-driven/dist/strict-spec-cli.js init
```

这将创建：
- `.strict-spec-driven/config.yaml` — 项目上下文和规则
- `.strict-spec-driven/specs/INDEX.yaml` — 规范索引
- `.strict-spec-driven/roadmap/INDEX.yaml` — 路线图索引
- `.strict-spec-driven/changes/` — 活跃和已归档变更目录

如果已存在 `.spec-driven/` 引导目录，`init` 会发出警告并继续。运行 `strict-spec-cli migrate` 将引导制品转换为严格 YAML。

## 第一个变更生命周期

### 1. 提议变更

为变更选择一个 kebab-case 名称，然后创建其规划制品脚手架：

**通过 Claude Code：**
```
/strict-spec-propose my-first-change
```

**通过 CLI：**
```sh
node dist/strict-spec-cli.js propose my-first-change
```

这只创建变更容器 `.strict-spec-driven/changes/my-first-change/`，不写任何规划制品。制品创建是惰性的：每个规划文件由第一次编写它的 `generate` 调用通过命名语义参数写出——绝不创建占位文件，被拒绝的首次写入不会留下任何东西。通过 CLI 编写各个制品：

```sh
node dist/strict-spec-cli.js generate my-first-change proposal --what "..." --why "..."
node dist/strict-spec-cli.js generate my-first-change design --approach "..."
# 可选：只有工作跨多个会话时才需要任务列表
node dist/strict-spec-cli.js generate my-first-change tasks --implementation --task first-task --text "..."
node dist/strict-spec-cli.js generate my-first-change questions --resolve requirement-problem --answer "..." --answered-by human
node dist/strict-spec-cli.js generate my-first-change delta-scene --target-scene my-scene --title "..." --area workflow --actor "..." --role "..." --precondition "..." --operation ADDED --step first-step --action "..." --covered-by <spec-id>:<requirement-id>
```

在起草任何一条需求之前，提议类 Skills 会先问：谁在行动、必须已经成立的是什么、一切顺利时逐步发生什么、主流程失败时会发生什么。当变更触及用户可观察行为时，这些答案会在 delta spec *之前*写成 delta scene，随后每条需求都从它所覆盖的流程步骤推导出来。纯技术变更没有参与者流程可描述，改为记录「为何不适用场景」。

由此编写出的制品：
- `proposal.yaml` — 是什么以及为什么
- `design.yaml` — 方案和关键决策
- `tasks.yaml` — 可选的实现和测试任务，只在工作跨多个会话时编写
- `questions.yaml` — 预置的需求问题及开放性问题，由 `/strict-spec-auto` 或 `/strict-spec-apply` 在实现前显式提出并解决
- `scenes/` — 增量场景文件，当变更触及用户可观察行为时创建；写在 `specs/` 之前，使每条需求都从流程步骤推导而来
- `specs/` — 增量规范文件，仅当变更有可观测的规范影响时才创建

这些制品的 YAML 结构与文件系统写入由 CLI 代码负责：AI 工作流通过 `generate` 的命名参数描述每一次变更，绝不自行书写 YAML 文本。编写不熟悉的制品前，先运行 `strict-spec-cli yaml-authoring-protocol` 查看完整的 CLI 独占编写协议，用 `<command> --help --json` 查看所属命令的契约，用 `schema-show` / `sample-show` 查看制品的 schema 和最小有效示例。制品声明的 `schema_file` 在共享 schema 缓存根目录 `~/.strict-spec-schemas/`（或 `STRICT_SPEC_SCHEMA_CACHE_DIR`）下解析，schema 的 `example_ref` 路径在缓存的 examples 树下解析——已安装的 Skills 绝不假设存在源码仓库的 `templates` 目录。

### 2. 实现变更

按 proposal 和 design 的描述实现变更；变更带有 `tasks.yaml` 时，逐一处理其中的待处理任务。默认下一步是
`/strict-spec-auto` 跑完整生命周期；如果你想手动控制，再使用
`/strict-spec-apply` 推进实现：

```
/strict-spec-auto
```

或者：

```
/strict-spec-apply my-first-change
```

有任务列表时，每次调用读取下一个待处理任务，实现它，将其标记为完成，并验证未变更的行为保持完整。

也可以通过 CLI 查看变更的下一步（`apply` 会把任务标记为完成，因此绝不用它查看状态）：
```sh
node dist/strict-spec-cli.js next my-first-change
```

### 3. 审查变更

实现完成后，运行审查：

```
/strict-spec-review my-first-change
```

审查以一道准备门禁开始：运行 `strict-spec-cli verify`，并修复安全的结构性问题直到通过。验证检查：
- 已有 `tasks.yaml` 中的每个任务均为 `status: complete`（任务列表本身是可选的）
- `questions.yaml` 中无开放性问题
- 所有规划制品通过严格 YAML 模式验证
- `specs/` 中的增量规范通过增量规范模式验证
- 变更触及的场景中，每个流程步骤都指名了覆盖它的需求或明确的免覆盖理由；诊断信息会给出记录覆盖的可运行命令
- 没有两个活跃变更以冲突的修改方式针对同一需求 ID

未完成的任务或开放性问题会让审查停下，让你回到 `/strict-spec-apply` 或先回答问题。验证通过后，审查先只根据规划制品重建需求、再阅读任何改动文件，为每个验收项给出结论，并要求配置的完整回归命令通过。

### 4. 归档变更

审查无问题后，归档变更以将其增量规范合并到主严格规范中：

```
/strict-spec-archive my-first-change
```

归档操作：
- 将增量规范合并到 `.strict-spec-driven/specs/` 主规范文件
- 将增量场景合并到 `.strict-spec-driven/scenes/` 并重新生成场景索引
- 将变更目录移至 `.strict-spec-driven/changes/archive/YYYY-MM-DD-my-first-change/`
- 重新生成严格规范索引
- 只提交属于该变更的文件，提交信息由变更摘要构建，然后把 `git push` 交给你明确确认；若存在无关的进行中改动导致归属不清，归档照常完成，但跳过提交并报告原因

## 自动化端到端生命周期

对于范围已经明确的变更，`/strict-spec-auto` 自动运行完整生命周期——提议、执行、审查（以验证开始）、归档并提交，`git push` 留给你：

```
/strict-spec-auto
```

仅当开放性问题需要用户输入或遇到不可恢复的错误时，该 Skill 才会暂停。


## 从引导状态迁移

如果你的项目使用旧版 `.spec-driven/` Markdown 工作流，将其迁移到严格 YAML：

```sh
strict-spec-cli migrate
```

迁移将支持的旧版规范、变更和路线图制品转换为 `.strict-spec-driven/` YAML 格式。不支持或模糊的格式会作为手动跟进事项报告。源 `.spec-driven/` 目录不会被修改。

迁移产出的每个制品从那一刻起都由 CLI 负责：之后的创建、更新、命名条目删除和整体删除都通过各制品的所属严格 CLI 命令进行，与全新初始化的项目完全一致。曾经附带占位规划文件的旧版脚手架已被惰性编写取代——迁移或新建的变更只有在 `generate` 调用第一次写入某个规划制品时才会获得它。
