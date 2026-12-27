# dsh-plugin-strict-spec

[English](README.md)

在 DeepSeek Harness（dsh）中只读查看严格工作流文档的插件。它把 Session
所在 workspace 的 `.strict-spec-driven/` 目录展示为文档树，并为每种严格 YAML
制品提供专属视图。

本包以 GitHub Release tarball 形式分发（Apache-2.0），消费端机器只需 dsh CLI
与 Release URL；npm registry 路径为可选，仅在实际发布后可用。

## 展示内容

- **两个入口。** 左侧边栏的 *Strict 文档* 行打开整页视图，页面提供 Session
  选择器，按 workspace 分组列出 Session 并记住上次的选择。右侧边栏引导中的
  *Strict 文档* 条目在对话旁打开一个绑定当前 Session 的标签页。
- **文档树。** 制品族按固定顺序出现——config、architecture、roadmap、changes、
  scenes、specs、tech、lessons、SOPs、design system——workspace 中不存在的族会被
  省略。归档分组默认折叠，展开时才读取。里程碑与计划变更显示其声明的状态，活跃
  变更显示任务完成度，被宿主目录列举上限截断的目录显示截断标记。文档树支持键盘
  导航。
- **专属视图**：变更制品（proposal、design、tasks、questions，以及 delta spec、
  delta scene、delta tech）、路线图制品（索引、里程碑、计划变更）、规范与场景
  （强调需求关键字，场景步骤的覆盖链接可打开对应需求）、项目上下文（config、
  architecture、技术标准、lessons、SOP、design system）。视图未布局的字段会追加
  在附加字段区，其他制品类型以通用结构化视图打开，因此不会隐藏任何内容。
- **实时刷新。** 已加载的目录和当前打开的文档会随磁盘文件变化自动更新。
- 对没有 `.strict-spec-driven/` 的 workspace 显示**空状态**；无法解析的 YAML
  显示带原始文本的解析错误视图。

## 只读保证

查看器不提供任何写入、编辑或删除严格工作流文件的控件，查看操作也不会改变任何
文件。视图按原样展示声明的字段值，从不计算路线图状态或校验结果。修改严格制品
仍照常通过 `strict-spec-cli` 进行。

唯一会把工作交给 Session 的控件是下文的里程碑目标启动按钮。它本身不写任何文件；
之后的文件变化都来自 Session 的 agent 执行所提交的目标。

## 一键完成下一个里程碑

当路线图索引文档在已绑定 Session 的界面中打开时——右侧栏标签页绑定当前活跃
Session，左侧页面绑定选择器中选中的 Session——索引视图会提供 **一键完成下一个
里程碑** 按钮。点击后会在视图内显示确认条，列出目标 Session 和完整的目标文本，
确认前不会发送任何内容。确认后向该 Session 提交一条 `/goal` 命令，与手动输入完全
相同，由宿主创建并启用目标，进度、暂停与恢复都在宿主自带的目标条中查看。

目标文本是固定的英文。它让 agent 反复运行 `strict-roadmap-recommend` 技能：第一
次推荐出的计划变更所属的里程碑成为目标里程碑，之后每轮都把它作为里程碑提示，
每个变更都经由 `strict-spec-auto` 一路完成到归档。当 `strict-spec-cli
roadmap-status` 报告该里程碑的所有计划变更都已完成时目标完成；遇到
`roadmap-error`、`refine-milestone`、完成前出现 `no-candidate`，或有需要人回答的
开放问题时，目标会带着原因进入 blocked。

如果 Session 拒绝——例如已有未完成的目标，或不提供 `/goal` 命令——视图会在行内
显示原因，不改动已有目标，按钮恢复可用。视图自身不推算下一个里程碑，由脚本化的
推荐决定。

## 内置严格工具链

插件自带严格工作流的工具链，因此装好插件即可使用 —— 不需要单独运行
`install.sh`，也不需要全局安装 `strict-spec-cli` 或注册技能包：

- 内置工具链开关**默认开启**。开启期间，插件把随插件打包的严格技能包注册
  到宿主的技能注册表，并且这些技能所给出的命令直接运行插件内置的
  `strict-spec-cli`（通过 dsh 宿主自身的 node 运行时调用）。插件不会向任何
  `bin` 目录写入内容，也不做任何 `PATH` 查找：内置 CLI 只在 Agent 会话内可用，
  终端中不可用。
- 开启期间，**外部副本优先**：项目或用户技能根目录下的同名严格技能（例如之前
  `install.sh` 安装的）优先于插件的内置副本，会话运行外部副本的正文与其声明的
  CLI。这是 dsh 技能注册表的设计分层——预设的本地发现注册在比本插件（部署级
  注册）更近的层，同层之内文件系统各根的 rank 也都高于 bundled 档——因此不需要
  任何预设覆盖或其他部署技巧。
- 内置副本是**零安装兜底**：没有外部副本的技能名自然落到插件的内置副本，什么
  都没装的机器仍能仅凭插件列出并运行全部严格技能。若在某台同时装有外部副本的
  机器上想让内置副本获胜，请移除外部副本（`bash install.sh --uninstall`
  可清除全局注册）。
- **无需加载即可在目录中区分内外副本**：内置条目的描述末尾带有来源标记，如
  `— built-in (dsh plugin 0.2.1)`，标明插件名与实际服务的版本；外部条目无标记。
- 整套工具链是**一个开关**，因为技能与 CLI 本是一体：被服务的技能正文是内置
  CLI 在会话中的唯一入口。关闭开关后内置技能消失，外部安装（如有）重新生效，
  查看器不受影响照常工作。`install.sh` 与全局安装路径在任何情况下都保持可用。

通过 profile 的 `cordis.patch.yml` 中插件行的 config 翻转开关 —— 无需重新安装：

```yaml
- id: ui-strict-spec
  name: dsh-plugin-strict-spec
  config:
    builtinTooling: false
```

省略 `config` 块（或整条记录）时开关保持默认值，即开启。

## 支持的 dsh 版本

同一个安装包支持两条 dsh 版本线。插件声明的 `engines.dsh` 为
`>=0.3.0-rc.1 <0.3.1 || >=0.4.0-rc.1 <0.4.1`，基于 dsh `0.4.0-rc.1` 构建，并在真实的
`0.3.0-rc.5` 和 `0.4.0-rc.1` 宿主中加载验证过。在该范围之外的 dsh 版本中，插件不注册任何文档界面，而不是
显示部分可用的查看器。

## 安装到 Web 客户端

按 URL 安装已发布的 Release tarball —— 无需检出仓库、无需构建、无需 npm 账号。
从仓库的 [Releases 页面](https://github.com/kw12121212/strict-spec-driven/releases)
选最新的 `plugin-v*` 标签安装其 tarball（以 0.13.0 为例）：

```sh
dsh plugin --profile web add https://github.com/kw12121212/strict-spec-driven/releases/download/plugin-v0.13.0/dsh-plugin-strict-spec-0.13.0.tgz
```

若存在 registry 发布，按名称安装亦可：

```sh
dsh plugin --profile web add dsh-plugin-strict-spec
```

随后重启 dsh 宿主（systemd 用户服务：`systemctl --user restart dsh-web.service`），
再从想阅读的工作区启动 web 客户端。升级时按同法安装新版本的 Release URL 并重启宿主。

### 开发安装

插件仓库同时提交了构建产物，所以本仓库的 checkout 可以直接安装——不需要先构建，
也不需要 bun。在插件目录执行：

```sh
dsh plugin --profile web add "link:$(pwd)"
```

也可以从 checkout 打包 tarball 安装：

```sh
dsh plugin --profile web add "$(pwd)/$(npm pack --silent)"
```

修改插件源码后，在 `plugins/dsh-strict-spec` 中执行
`bun install && bun run build`，并提交重建后的 `dist/`：回归套件会把仓库里的
构建产物与一次全新构建逐字节比对，出现漂移即失败。包的 `prepare` 脚本只在构建
产物缺少文件时才重建，因此不完整的 checkout 会自行修复。`link:` 安装会跟随之后
的重新构建；tarball 安装是固定副本，需要重新打包并再次 add 才能替换。然后在要
查看的 workspace 中启动 Web 客户端：

```sh
cd /path/to/your/project
dsh web
```

使用 `dsh plugin --profile web remove dsh-plugin-strict-spec` 卸载插件。

## 升级 dsh 宿主

插件固定在经过验证的 dsh 版本线上（见上文 `engines.dsh`），按照本仓库
narrow-engines-dsh-pin 技术标准，放宽该范围本身就是一次独立的 planned
change——绝不在其他变更里顺手改动。升级 dsh 宿主之后：

1. 用 `dsh --version` 核对当前版本是否仍在固定范围内。
2. 找不到 *Strict 文档* 面板？这是版本范围在起作用，不是安装坏了：超出范围时
   插件刻意不注册任何文档界面。
3. 规划一次独立变更，把 `plugins/dsh-strict-spec/package.json` 的
   `engines.dsh` 加入新的补丁线（并去掉不再支持的版本线），在保留的每条版本线的
   真实宿主上重新测试查看器，并随变更落地所需的适配修正。同时把 `@deepseek-ai/*` devDependencies 升到同一版本，并确认
   `bun.lock` 里没有旧版本的 `@deepseek-ai/dsh-*` 传递依赖：`bun install` 会保留
   它们，而版本混杂会让 `bun run lint` 发现不了接口变化。
4. 在该变更的 checkout 中重新构建（在 `plugins/dsh-strict-spec` 内执行
   `bun install && bun run build`）；tarball 安装需要重新打包并再次 add，
   `link:` 安装持续指向 checkout，只需重新构建。
5. 重启 `dsh web`（Desktop 需先完全退出）让 profile 重新组合，然后刷新页面。

本流程最近一次在 dsh `0.3.0-rc.5` 和 `0.4.0-rc.1` 上完整执行过：构建、tarball 安装到隔离
profile、启动宿主、在浏览器中加载两个入口。

## 安装到 Desktop profile

`desktop` profile 归 DeepSeek Harness Desktop 应用所有，通过 npm 安装的 `dsh`
会拒绝管理它。请改用 Desktop 安装包自带的 `dsh` 命令：

1. 先打开一次 DeepSeek Harness Desktop，让它初始化自己的 profile，然后完全
   退出。
2. 使用 Desktop 自带的 `dsh`，针对 desktop profile 执行同样的 `add` 命令，
   可使用任一种安装来源：

   ```sh
   dsh plugin --profile desktop add "link:/path/to/strict-spec-driven/plugins/dsh-strict-spec"
   ```

3. 重新启动 Desktop。

安装期间请保持 Desktop 关闭；卸载时同样使用 `remove dsh-plugin-strict-spec`。

以上 Desktop 步骤依据 dsh 0.2.1-rc.2 关于 Desktop 专属 profile 的文档编写，尚未
端到端实际运行验证；Web 客户端安装是已验证的路径。
