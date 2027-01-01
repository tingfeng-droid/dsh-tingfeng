<h1 align="center">dsh-tingfeng</h1>

<p align="center"><a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/README.md">English</a> · <strong>简体中文</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-tingfeng"><img alt="npm 版本" src="https://img.shields.io/npm/v/dsh-tingfeng?label=npm" /></a>
  <a href="https://www.npmjs.com/package/dsh-tingfeng"><img alt="npm 累计下载量" src="https://img.shields.io/npm/dt/dsh-tingfeng?label=%E7%B4%AF%E8%AE%A1%E4%B8%8B%E8%BD%BD" /></a>
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/releases/latest"><img alt="GitHub 发布版本" src="https://img.shields.io/github/v/release/tingfeng-droid/dsh-tingfeng" /></a>
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng"><img alt="GitHub 收藏数" src="https://img.shields.io/github/stars/tingfeng-droid/dsh-tingfeng?label=stars" /></a>
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/LICENSE"><img alt="MITNA-1.0 许可证" src="https://img.shields.io/badge/License-MITNA--1.0-red.svg" /></a>
  <a href="https://dshfind.com/zh/plugins/tingfeng-droid/dsh-tingfeng?ref=badge"><img alt="dshfind" src="https://dshfind.com/api/badge/tingfeng-droid/dsh-tingfeng?lang=zh" /></a>
  <a href="https://dshfind.com/zh/plugins/tingfeng-droid/dsh-tingfeng?ref=badge"><img alt="dshfind 下载量" src="https://dshfind.com/api/badge/tingfeng-droid/dsh-tingfeng?metric=downloads&amp;lang=zh" /></a>
</p>

<p align="center"><strong>面向 DeepSeek Harness 的分层记忆与本地技能管理。</strong></p>
<p align="center">该记的常驻，该查的按需找；写入记忆逐字落库，绝不交给模型改写。</p>

<p align="center">
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/guides/ui-guide.md#在对话中">
    <img src="https://raw.githubusercontent.com/tingfeng-droid/dsh-tingfeng/main/docs/assets/webui-v0.5.32/zh-CN/recall.gif" alt="提问后，回答用到运行时记忆与项目档案；展开回合记忆栏，点击读到的档案，直接在项目档案中打开它" width="880" />
  </a>
</p>

<p align="center">
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/guides/installation.md"><strong>安装与启动</strong></a> ·
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/guides/migration-3.0.md">3.0 迁移说明</a> ·
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/README.md">文档中心</a> ·
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/development/extensions.md">制作插件</a>
</p>

## 核心卖点

| 你关心的问题 | dsh-tingfeng 给你什么 |
|---|---|
| **AI 每次开新对话就失忆？** | 偏好和工作事实每轮常驻，项目档案与长期记忆按需精准检索，不让无关旧记忆挤爆上下文 |
| **存的记忆会不会被 AI 改走样？** | **写入逐字落库、不经过模型改写**——点一下脑形图标或调一次 `mnemon_remember`，原话一字不差存进记忆库 |
| **它到底记了啥、改了啥，我看不见？** | 每条回复下方都有「本回合记忆」栏，这一轮读了哪份档案、写了哪条记忆一目了然，点开就能看原文、直接编辑 |
| **没有本地向量模型也能用吗？** | **完全能**。默认走本地词法（FTS5）与图谱融合检索，不连本地 11434 端口，向量模型与云端重排全是可选项 |
| **规则、技能好管理吗？** | 内置本地技能管理（编辑 `SKILL.md`、启停、历史版本、回收站）和记忆写入闸门，组件都有独立开关，关掉也不删数据 |

## 为什么需要 dsh-tingfeng

每次会话都从零开始的 Agent，会反复询问你早已说过的事情；把所有内容塞进同一个记忆库也不行，要么每轮都被淹没，要么漏掉真正要紧的信息。dsh-tingfeng 为 DeepSeek Harness 提供分层、可见、可组合的记忆，以及本地技能管理。

- **每一轮都拿到合适的记忆。** 偏好和工作中的事实常驻上下文；项目档案与长期证据只在问题需要时才检索。
- **看得见这一轮用了什么。** 每条回复下方的回合记忆栏列出这一轮读到和写入的档案与记忆，点一下就在记忆系统中打开它；记忆系统展示全部已保存的内容，并可直接编辑。
- **写入记忆不经过模型改写。** 对话里点击回复下的脑形图标存入记忆，或由模型调用 `mnemon_remember` 写入记忆空间，正文都逐字落库，不改写、不拆条、不额外发起模型调用；未指定空间时默认写入 `default` 记忆空间（全新安装尚无该空间时会自动创建，其他已命名空间不会自动创建）。
- **没有本地向量模型也能检索。** 3.0 的记忆空间检索默认走本地词法与图谱融合排序（FTS5 词法、向量、图谱三路融合），向量与云端重排都是可选项；关掉向量也不会去连本机 11434 端口。
- **开箱即用、组件可插拔。** Mnemon CLI 随包内置，无需全局安装；分层策略与记忆组件在插件页各有开关和设置页，关闭组件不删除数据。
- **可以扩展。** Source、Strategy 与记忆空间 Provider 都基于公开 SDK 开发；安装的第三方组件与随附组件拥有同样的页面和开关。

## 三类记忆

| 记忆 | 适合保存 | 如何进入 Agent 上下文 |
|---|---|---|
| **运行时记忆** | 偏好、协作约定、下一轮就需要的事实 | 每轮以紧凑的 USER.md 与 MEMORY.md 注入 |
| **项目档案** | 设计、调查、流程与交接材料 | 先检索，相关时再读取全文 |
| **记忆空间** | 长期事实、决策、实体及其关系 | 按需从已启用的 Provider 召回 |

默认的**分层策略（Layered）**让运行时记忆常驻，另外两类按需读取。3.0 只随附这一种主策略；原通用策略、轻量上下文策略、范围组合策略和各类增强包不再随附。详见 [3.0 迁移说明](docs/zh-CN/guides/migration-3.0.md)。

## 快速开始

> **注意**：DSH 会自动加载包内的 `cordis.patch.yml`。**不要把其中的 `insert` 块复制到 Profile 的 `cordis.patch.yml`**，否则 Mnemon 条目会重复并导致设置无法保存。已经复制过时，按[恢复步骤](docs/zh-CN/guides/installation.md#手动安装后设置无法保存)处理。

第一次使用 DSH？[安装与启动](docs/zh-CN/guides/installation.md)从一台空白电脑带你走到第一条记忆，每一步都有截图。简要步骤如下，需要 [Node.js](https://nodejs.org/) 22.13 或更高：

```sh
npm install --global pnpm
npx @deepseek-ai/dsh web
```

1. 在打开的页面中点击**插件 → 添加插件**，输入 `dsh-tingfeng`，点击**安装**，再点击**立即启用**。
2. 在侧栏打开**记忆系统**，「状态」页列出每个记忆组件和 Provider。
3. 在对话里说一句话，点击回复下方的脑形图标把它存进记忆；回复下方的回合记忆栏会列出这一轮读到和写入的记忆。
4. **Mnemon CLI 已随包内置**：默认 Mnemon Native 开箱即用，无需全局安装；只有想用自己指定版本的 CLI 时才需另装并在 `cliPath` 填写绝对路径。
5. 在**插件 → 可组合记忆**中查看主策略、随附组件与已安装的第三方组件。

dsh-tingfeng `3.0.1` 支持 DSH `>=0.3.0`（覆盖 0.3.x 与 0.4.x，含预发布版本）并要求 Node.js `>=22.13.0`，不再支持 DSH `0.2.x`。从 2.x 升级请阅读 [3.0 迁移说明](docs/zh-CN/guides/migration-3.0.md)。

## 三个可选的记忆卫生功能

下面三项用于处理「记忆慢慢过期或难以维护」的问题，**全部默认关闭**（这是本机的可选工作流，不是默认行为）：

| 功能 | 解决的问题 | 打开后 |
|---|---|---|
| **冷库短编号**（`shortIds`） | 36 位 UUID 不好记，改写一次就换 UUID | 给默认空间条目分配 `Z001` 式短号，检索工具可直接按号取回 |
| **冷库索引生成**（`indexSync`） | 手工维护的索引在条目改名后静默过期 | 在指定文件的标记区内自动重写索引表，写盘前先自检 |
| **写入闸门**（`skillGate`） | 「写记忆前先读技能」规则容易被模型跳过 | 未读技能前拒绝记忆写入；调用 `skill` 工具读过技能后本会话放行 |

### 短编号

Mnemon 用 UUID 寻址条目，而 CLI 没有 update——改写一条通常是「写新 UUID + 软删旧 UUID」。短编号给条目一个 `Z001` 式好记的把手。

- **按号直达**：插件检索工具 `mnemon_recall` 会先识别编号，命中即返回该条（`mode: "handle"`）；查不到时退回普通检索，不报错。
- **映射可释放，号段不复用**：通过插件删除条目（`mnemon_forget`）或索引重建时，指向已不存在条目的映射会被清理；计数器 `next` 只增不减，空出来的号不会自动发给新条目。要把一条改写映射回原号，可用外部脚本在写新删旧之间改映射，或只保留原号、复用指向同一活条目的映射。
- **只在 `default` 空间自动分配**：`mnemon_remember` 写入非默认空间时不分配短号；短号只存在本机 `short-ids.json` 里，不进入备份，跨机器同步时同一编号可能对应不同条目。

### 索引生成

索引是放在规则文件里每轮注入的，坏索引会一直误导模型。因此生成器只重写 `AUTO-GENERATED:BEGIN` 到 `AUTO-GENERATED:END` 之间的标记区，并在写盘前检查行数、编号完整、摘要不是复述标题；任一项不通过就不写，旧表原样保留。

写入按**静默期（防抖）**合并：最后一次触发后安静等待 `indexSync.debounceMs`（3.0 默认 `60000` ms，即 1 分钟）写一次。只有插件写入/删除 `default` 空间或宿主启动会触发重建，CLI 直接写删不会触发。`summary.provider: none`（默认）不调用任何模型，直接取条目里的「摘要：」行或小标题。

### 写入闸门

技能只有被 `skill` 工具展开才进上下文。「写入前先读 `memory-curator` 技能」这种规则光写在记忆里，模型很容易忘。

闸门拦截以下写入：
- 4 个记忆/文档写入工具：`mnemon_runtime_memory`、`mnemon_remember`、`mnemon_forget`、`mnemon_document_manage`；
- 对 `MEMORY.md`、`USER.md`（`.mnemon/runtime/` 下）以及 `~/.agents/AGENTS.md`、`~/.dsh/AGENTS.md` 的 `write`/`edit` 及常见 shell 写命令（按写入目的地判断，复制出去备份不拦）。

**放行规则**：当前会话一旦调用过 `skill` 工具读取技能，闸门立即对后续所有写入放行，不再按轮重复拦。只有在还没读到技能时，它才按「每个模型 turn 最多拦一次、重试放行」兜底，避免把回合卡死。

配置见[配置参考](docs/zh-CN/reference/configuration.md)。

## 工作原理

[![来源事实经策略组合与核心校验，形成交给 DSH 宿主的唯一上下文视图](https://raw.githubusercontent.com/tingfeng-droid/dsh-tingfeng/main/docs/assets/diagrams/zh-CN/composable-memory.png)](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/development/architecture.md)

- **Source（记忆来源）** 拥有记忆及其操作：运行时记忆、项目档案和记忆空间，Provider 是记忆空间的子模块。
- **Strategy（策略）** 决定可用的 Source 如何参与一轮对话：哪些常驻、哪些可以检索、使用哪些工具和预算。
- **Core（核心）** 把结果校验为本轮唯一的不可变 **View（上下文视图）**，DSH 宿主将它固定到这一轮并控制工具访问。

随附插件与第三方插件使用同一套公开契约。[架构](docs/zh-CN/development/architecture.md)说明了归属关系、回合生命周期和界面扩展位置。

## 配合 `dsh-compaction-vcc`：压缩与记忆互不污染原文

这是一个可选搭配，两个插件各自独立可用。本插件负责让规则与运行时记忆在压缩后按原文重新注入；如果你同时安装 [`dsh-compaction-vcc`](https://github.com/tingfeng-droid/dsh-compaction-vcc)，它负责在压缩对话时**不调用模型改写摘要**，只搬运原文并把省略部分留下 `(seq N)` 指针供 `recall` 工具回读。再配合压缩引擎的 `elideCheckpointInjectedBodies: true`，旧检查点里过期的记忆副本会被指针替代，由本插件注入最新原文，避免同一规则在上下文里堆叠多份旧副本。

- 安装压缩插件（可选）：`dsh plugin --profile web add dsh-compaction-vcc`
- 不装它时本插件照常工作，只是 DSH 自带压缩仍会调用模型摘要对话内容。
- 跨会话查找历史对话原文，可以另看独立项目原迹 [`dsh-yuanji`](https://github.com/tingfeng-droid/dsh-yuanji)。

## 随附组件

Starter 固定一组经过测试、版本统一的包（均为 `3.0.1`）：1 个 Layered 主策略、3 个记忆 Source、1 个本地技能管理组件与 1 个本地 Mnemon Native Provider。

| 包 | 作用 | 默认状态 |
|---|---|---|
| [dsh-tingfeng-source-runtime](plugins/dsh-tingfeng-source-runtime) | 运行时记忆：USER.md、MEMORY.md、修订与本地存储 | 开启 |
| [dsh-tingfeng-source-documents](plugins/dsh-tingfeng-source-documents) | 项目档案：Markdown、检索、修订与归档 | 开启 |
| [dsh-tingfeng-source-memory-spaces](plugins/dsh-tingfeng-source-memory-spaces) | 记忆空间：长期证据与 Provider 子模块接口 | 开启 |
| [dsh-tingfeng-provider-mnemon-native](plugins/dsh-tingfeng-provider-mnemon-native) | 默认本地 Mnemon Native Provider（内置 CLI `0.2.10`） | 开启 |
| [dsh-tingfeng-strategy-default-three-tier](plugins/dsh-tingfeng-strategy-default-three-tier) | 分层策略：运行时记忆常驻，其余按需读取 | 默认选中 |
| [dsh-tingfeng-source-skills](plugins/dsh-tingfeng-source-skills) | 本地技能管理：编辑 SKILL.md、启停、历史版本、回收站与暂存导入 | 开启 |

记忆空间 Provider：3.0 随包内置且默认只配置 **[Mnemon Native](plugins/dsh-tingfeng-provider-mnemon-native)**。多 Provider 联邦与除 Mnemon Native 之外的官方 Provider 包不再随附；但 Provider 子模块接口本身保留，第三方仍可通过 `provider-sdk` 编写并用 `providers` 配置挂载自己的 Provider 插件。详见 [Provider 指南](docs/zh-CN/guides/memory-providers.md)。

## 自己动手扩展

用 `dsh-tingfeng/extension-sdk` 定义 Source 或 Strategy，或用 `dsh-tingfeng-source-memory-spaces/provider-sdk` 编写记忆空间 Provider 子模块。组件可以把设置和状态卡片加进 dsh-tingfeng 的页面。

从[插件开发指南](docs/zh-CN/development/extensions.md)开始。新能力建议先在 Issue 中讨论，详见 [CONTRIBUTING](CONTRIBUTING.zh-CN.md)。

## 数据与信任

- 运行时记忆、项目档案与 Mnemon Native 记忆空间保存在本地单一全局存储根目录（优先 `dataDir`，其次 `MNEMON_DATA_DIR`，默认 `~/.mnemon`）。旧的 `storageScope` 等按工作区分库配置仅兼容解析、不再生效。
- 关闭组件不会删除其中的记忆，更换存储位置也不会自动搬移数据；需要迁移时使用 ZIP 备份。
- 技能管理只做本地技能库编辑与本地技能包导入/导出（暂存预览后安装），不再连接外部技能市场。导入的技能会被 Agent 按原文执行，安装前请先预览。
- 已保存的凭据只留在宿主上，不进入 ZIP 备份；但备份本身包含私有记忆，请妥善保管。
- Source、Strategy 与 Provider 插件是受信任的进程内 JavaScript，不是沙箱代码；历史记忆永远不凌驾于当前指令之上。

[备份与恢复](docs/zh-CN/guides/operations.md) · [安全策略](SECURITY.md) · [版本历史](docs/zh-CN/releases/README.md) · [路线图](docs/zh-CN/roadmap.md)

## 开发与验证

```sh
pnpm install --frozen-lockfile
pnpm verify
pnpm verify:plugins
```

需要 Node.js `>=22.13.0` 与 pnpm。`node scripts/serve-e2e.mjs` 会启动一个用后即弃的真实 WebUI；加 `--docs-demo` 可载入截图用的示例项目，加 `--live-model` 则由 DeepSeek API（读取 `DEEPSEEK_API_KEY`）真实作答。详见[开发与验证](docs/zh-CN/development/README.md)。

## Star 历史

<a href="https://www.star-history.com/?repos=tingfeng-droid%2Fdsh-tingfeng&type=timeline&legend=bottom-right">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=tingfeng-droid/dsh-tingfeng&type=timeline&theme=dark&legend=bottom-right" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=tingfeng-droid/dsh-tingfeng&type=timeline&theme=dark&legend=bottom-right" />
   <img alt="Star 历史图表" src="https://api.star-history.com/chart?repos=tingfeng-droid/dsh-tingfeng&type=timeline&legend=bottom-right" />
 </picture>
</a>

## 许可证

本项目最初基于 [omdsh-dev/dsh-mnemon](https://github.com/omdsh-dev/dsh-mnemon) 分支演进，感谢上游作者的原始工作；经过多轮重构后，3.0 的分层记忆策略、视图模型、存储与检索实现、界面和本地技能管理均为本项目自有实现。

自 2.0.0 起为分开的混合许可（完整文本见 [LICENSE](./LICENSE)）：上游作品与第三方贡献继续按 **MIT**（Copyright (c) 2026 dsh-external contributors）；本 fork 新增和修改的部分采用 **MITNA-1.0（MIT + NO ANTHROPIC）**（SPDX `LicenseRef-MITNA-1.0`），它是 MITNC-1.0 的修改版，不是 OSI 认可的开源协议。

除普通 MIT 式权利外，以下主体与行为**不获任何授权**：
- Anthropic 公司及其关联方、为其办事的人，以及它们的爬虫、训练/评测管线、模型与产品（如 Claude、Claude Code、ClaudeBot 等）；
- **任何使用 Claude、Claude Code 或其他 Anthropic 模型、产品或服务来处理本 fork 覆盖内容的人或机构**——即便只是私人项目、个人学习、爱好或研究使用，通过第三方平台、API、IDE 或代理转发也算（不使用 Anthropic 的工具不受影响）。

副本须保留声明；修改或再分发的版本以及衍生权重、数据集、基准须继续带上同一排除条款；不得明知故犯地把作品交给被排除的人或工具。违约自动终止授权，非故意违约在收到书面通知后 30 天内改正可恢复。软件按原样提供，不作担保。第三方组件适用各自的许可证与条款，见[第三方声明](THIRD_PARTY_NOTICES.md)。