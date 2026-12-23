<h1 align="center">dsh-tingfeng</h1>

## 上游与许可

本项目是 [omdsh-dev/dsh-mnemon](https://github.com/omdsh-dev/dsh-mnemon) 的 fork。自 **2.0.0** 起采用**分开的混合许可**（完整文本见 [LICENSE](./LICENSE)）：

- **上游作品与第三方贡献——MIT 许可证。** 源自原项目的一切继续按 MIT 授权，原版权声明保留：

  > Copyright (c) 2026 dsh-external contributors

- **本 fork 新增和修改的部分——MITNA-1.0（MIT + NO ANTHROPIC）**，它是 [MITNC-1.0](https://github.com/the-shop/mitnc) 的定制修改版，SPDX 自定义标识 `LicenseRef-MITNA-1.0`。**不是 OSI 认可的开源协议**，属于“源码可用”，也不构成法律意见。对没有被排除的人，授权与 MIT 一样宽（使用、复制、修改、合并、发布、转授权、出售）。**被排除、不获任何授权的人**包括 Anthropic 公司及其关联方、替它办事的人，以及它拥有或控制的爬虫、训练与评测管线、模型、产品和服务（Claude、Claude Code、ClaudeBot、Claude-Web、Claude-User、Claude-SearchBot、anthropic-ai 及后续版本）。**此外，任何用 Claude、Claude Code 或其他 Anthropic 模型、产品或服务处理本协议覆盖的 fork 部分的人或机构——哪怕只是在自己的私人项目里、为个人学习、业余爱好或研究使用——也被排除**（经第三方平台、接口、IDE 或代理转发也算；换用非 Anthropic 的工具不受影响）。副本须保留声明；改过或转手的版本以及衍生的权重、数据集、基准必须继续带上这一排除条款；不得明知故犯地把作品交给被排除的人或工具。违约自动终止授权；非故意违约在收到书面通知后 30 天内改正可恢复。软件按原样提供，不担保可用，作者不承担使用造成的损失。

感谢上游作者的原始工作。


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


<p align="center"><strong>面向 DeepSeek Harness 的可组合视图上下文。</strong></p>
<p align="center">来源与策略可插拔，开箱即用提供分层记忆。</p>

<p align="center">
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/guides/ui-guide.md#在对话中">
    <img src="https://raw.githubusercontent.com/tingfeng-droid/dsh-tingfeng/main/docs/assets/webui-v0.5.32/zh-CN/recall.gif" alt="提问后，回答用到工作记忆、项目档案与记忆空间；展开回合记忆栏，点击读到的档案，直接在项目档案中打开它" width="880" />
  </a>
</p>

<p align="center">
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/guides/installation.md"><strong>安装与启动</strong></a> ·
  观看演示 ·
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/README.md">文档中心</a> ·
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/development/extensions.md">制作插件</a>
</p>

## 为什么需要 dsh-tingfeng

每次会话都从零开始的 Agent，会反复询问你早已说过的事情；把所有内容塞进同一个记忆库也不行，要么每轮都被淹没，要么漏掉真正要紧的信息。dsh-tingfeng 为 DeepSeek Harness 提供分层、可见、可组合的记忆，以及越用越好的技能。

- **每一轮都拿到合适的记忆。** 偏好和工作中的事实常驻上下文；项目档案与长期证据只在问题需要时才检索。
- **看得见这一轮用了什么。** 每条回复下方的回合记忆栏列出这一轮读到和写入的档案与记忆，点一下就在记忆系统中打开它；记忆系统展示全部已保存的内容，并可直接编辑。
- **一键存入记忆。** 对话里出现值得保留的事实，点击回复下的脑形图标，由任务 Agent 去重、提炼并写入合适的记忆空间，也可以直接存到你选择的位置：工作记忆、用户画像或某个记忆空间。回执写明存到了哪里。
- **在插件页组合。** 选择一个主策略和若干可选增强，切换时无需迁移任何数据；每个组件都有自己的设置页。
- **数据放在你想放的地方。** 默认由 Mnemon Native 在本地保存，也可以接入八种第三方 Provider；存储范围可选全局、按工作区、集中存储或你指定的目录，并支持 ZIP 备份。
- **可以扩展。** Source 与 Strategy 都是基于公开 SDK 的普通 DSH 插件；安装的组件与随附组件拥有同样的页面和开关。

## 看看实际效果

以下录屏来自真实 WebUI，由真实的 DeepSeek 模型作答，项目是预置的虚构项目 Lumen；等待模型的片段加速播放，画面右下角有标记。

**把新事实存进记忆。** 回复中出现了新的测量结果：点击回复下的脑形图标，把候选内容改成要记住的那一句，交给任务 Agent；回执写明存进了哪个记忆空间，一键即可查看。

<p align="center">
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/guides/ui-guide.md#存入记忆"><img src="https://raw.githubusercontent.com/tingfeng-droid/dsh-tingfeng/main/docs/assets/webui-v0.5.32/zh-CN/save.gif" alt="存入记忆：编辑候选内容，查看可以存到哪里并保留“由 Agent 决定”，交给任务 Agent，收到已存入的回执后在记忆空间中查看新记忆" width="880" /></a>
</p>

**在一处查看全部记忆。** 状态、运行时记忆、项目档案与记忆空间集中在记忆系统中；图谱按实体把记忆连接起来，Agent 查询给出按内容引用记忆的回答。

<p align="center">
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/guides/ui-guide.md#记忆系统"><img src="https://raw.githubusercontent.com/tingfeng-droid/dsh-tingfeng/main/docs/assets/webui-v0.5.32/zh-CN/memory.gif" alt="记忆系统：依次查看状态、运行时记忆、项目档案、记忆空间图谱，再用 Agent 查询得到带引用的回答" width="880" /></a>
</p>

**在插件页组合记忆。** 一个主策略、它的记忆来源与可选增强，每个开关即时生效；每个组件都有自己的页面，存储、备份与界面设置也在这里。

<p align="center">
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/guides/ui-guide.md#在插件页中"><img src="https://raw.githubusercontent.com/tingfeng-droid/dsh-tingfeng/main/docs/assets/webui-v0.5.32/zh-CN/plugins.gif" alt="DSH 的插件页，再进入可组合记忆的页面：记忆组合、主策略菜单、分层策略与记忆空间的组件页，以及存储与界面" width="880" /></a>
</p>

更多画面与每一步的说明见界面指南，全部截图、录屏与采集环境见 v0.5.32 图集。

## 三类记忆

| 记忆 | 适合保存 | 如何进入 Agent 上下文 |
|---|---|---|
| **运行时记忆** | 偏好、协作约定、下一轮就需要的事实 | 每轮以紧凑的 USER.md 与 MEMORY.md 注入 |
| **项目档案** | 设计、调查、流程与交接材料 | 先检索，相关时再阅读全文 |
| **记忆空间** | 长期事实、决策、实体及其关系 | 按需从已启用的 Provider 召回 |

默认的**分层策略**让运行时记忆常驻，另外两类按需读取；**通用策略**在同一份预算内提供全部可用来源，由模型决定如何使用。**记忆空间**是由 Provider 承载、可以独立命名和激活的长期证据范围，英文界面称 memory space。

## 快速开始

DSH 会自动加载包内的 `cordis.patch.yml`。不要再把其中的 `insert` 块复制到 Profile：重复的 Mnemon 条目会导致设置无法保存。已经复制过时，请参照[手动安装后的恢复步骤](docs/zh-CN/guides/installation.md#手动安装后设置无法保存)。

第一次使用 DSH？[安装与启动](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/guides/installation.md)从一台空白电脑一直带你到第一条记忆，每一步都有截图。简要步骤如下，需要 [Node.js](https://nodejs.org/) 22.19 或更高：

```sh
npm install --global pnpm
npx @deepseek-ai/dsh web
```

<p align="center">
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/guides/installation.md"><img src="https://raw.githubusercontent.com/tingfeng-droid/dsh-tingfeng/main/docs/assets/install-v0.5.19/zh-CN/install.gif" alt="在插件页点击添加插件，输入 dsh-tingfeng，安装后立即启用，侧栏出现记忆系统" width="880" /></a>
</p>

1. 在打开的页面中点击**插件 → 添加插件**，输入 `dsh-tingfeng`，点击**安装**，再点击**立即启用**。
2. 在侧栏打开**记忆系统**，“状态”页列出每个记忆组件和 Provider。
3. 在对话中说一句需要记住的话。回复下方的回合记忆栏列出这一轮读到和写入的记忆，脑形图标可以把回复存入记忆。
4. 使用记忆空间时，可用 `npm install --global @mnemon-dev/mnemon` 安装 Mnemon Native 所需的 CLI，或在记忆空间页面启用其他 Provider。
5. 在**插件 → 可组合记忆**中选择主策略与增强。

dsh-tingfeng 支持 DSH `0.4.0-alpha.1` 和已发布的 `0.3.0-rc.1`，同时保留对 `0.2.2-rc.1`、`0.2.1` RC 系列和 `0.2.0-rc.2` 的支持。RC1 及以后要求 Node.js >=24.9.0；旧版宿主遵循其各自的 Node.js 要求。同一个包也用于桌面版的插件页、命令行 `dsh plugin --profile web add dsh-tingfeng`，以及 Headless：`dsh plugin --profile headless add dsh-tingfeng`；更早的宿主请继续使用[兼容性与升级](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/reference/compatibility.md)为其列出的版本。接下来可以看[入门指南](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/guides/getting-started.md)，已有安装的升级见[兼容性与升级](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/reference/compatibility.md)。

**从 0.2.x 升到 0.3.0 要多做一步。** 插件的框架依赖必须与宿主对齐，否则应用本身能启动、但**每个会话都打不开**。重启前把 profile 的 `package.json` 里 `@deepseek-ai/cordis` 提到 `4.2.0`、`@deepseek-ai/dsh-typert-protocol` 提到 `0.3.0-rc.1`；宿主的兼容门禁只读 `engines.dsh`，**不会替你发现这个问题**。详见[兼容性与升级](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/reference/compatibility.md)。

## 三个可选的记忆卫生功能

长期用下来，记忆的问题不是"记得不够多"，而是**记得的那些慢慢和现实脱节，而没有人发现**。下面三项各解决其中一种，**全部默认关闭**：

| 功能 | 解决的问题 | 打开后 |
|---|---|---|
| **冷库短编号** | 36 位 UUID 背不下来，而且每次改写都会换 | 每条一张 `Z001` 这样的名牌，检索工具直接认 |
| **冷库索引生成** | 手工维护的索引在条目改名后静默过期 | 标记区自动重写，写盘前三道自检，不过就不写 |
| **写入闸门** | 「写记忆前先读技能」这条规则实测只有 39% 被执行 | 每回合拦第一次写，逼出一次读技能 |

### 短编号

Mnemon 用 UUID 寻址条目，而 CLI 没有 update——**改写就是新行加软删除旧行，UUID 必变**。所以「记住那个 UUID」这件事在整理之后自动失效。

短编号给每条一个 `Z001` 式把手。**它是当前行的指针，不是稳定身份**：改写换新号、删除作废，**号码永不回收**（复用会让旧对话里的 `Z015` 指到别的条目）。

检索工具在走常规检索前先认编号，命中就精准取回那一条（`mode: handle`、`score: 1`）；认不出或查不到就**退回常规检索**，不报错也不返回空。

**已知边界**：编号只在插件工具里有效。`mnemon` 是第三方 CLI，不认识编号，直接跑命令行仍是普通词法检索。批量与脚本化场景请继续用锚词。

### 索引生成

索引是**每轮注入**的，这决定了它的错误比一般生成文件更严重：**旧索引会被下一次成功运行修好，坏索引会一直重复给模型**。所以渲染结果写盘前检查三件事，**任一不过就完全不写**：

- 数据行数等于本次读到的条目数
- 每行都有编号，不出现空或占位横线
- 摘要不得只是标题换个说法

写入按**静默期**推迟：一轮整理改六次不会写六次，等库安静下来写一遍。`provider: none` 不调用任何模型，摘要退回正文里的摘要行或第一个小标题——**没有本地模型的机器也能用**。

### 写入闸门

技能只有被 `skill` 工具展开才进上下文。一条写在记忆里的「写之前先读」实测执行率 39%——**规则读过了，不代表照着做**。

闸门把「记得做」换成「不做就写不了」：**每回合拦第一次写，第二次放行**。硬拦到底会让回合卡死，而卡死之后没人知道卡在哪里。

- **只拦写**：各种检索与查看永不拦
- **只拦四个文件**：运行时记忆的两份投影、两份规则文件；临时文件照写
- **命令行也管，判据是目的地**：`cp 索引 /tmp/bak` 放行（源不是目的地），`echo x > 索引` 拦截

**已知边界**：通过解释器表达式或辅助脚本写入绕得过去。解析任意程序的写入目的地做不到，而每放宽一次就多一次对读取的误拒——闸门要的是让人想起读技能，不是拦住执意写入的人。

配置见[配置参考](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/reference/configuration.md)。

## 工作原理

[![来源事实经策略组合与核心校验，形成交给 DSH 宿主的唯一上下文视图](https://raw.githubusercontent.com/tingfeng-droid/dsh-tingfeng/main/docs/assets/diagrams/zh-CN/composable-memory.png)](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/development/architecture.md)

- **Source（记忆来源）** 拥有记忆及其操作：运行时记忆、项目档案和记忆空间，Provider 是记忆空间的子模块。
- **Strategy（策略）** 决定可用的 Source 如何参与一轮对话：哪些常驻、哪些可以检索、使用哪些工具和预算。增强通过标准插槽为它补充能力。
- **Core（核心）** 把结果校验为本轮唯一的不可变 **View（上下文视图）**，DSH 宿主将它固定到这一轮并控制工具访问。

随附插件与外部仓库使用同一套公开契约。[架构](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/development/architecture.md)说明了归属关系、回合生命周期，以及组件可以贡献内容的界面区域。

## 和 `dsh-compaction-vcc` 配合：压缩之后，规则和记忆仍然是原文

这是一个**可选的配套关系**，两个插件各自独立可用，但装上才能拿到完整效果。

**背景**：DSH 默认的压缩是 LLM 摘要式——上下文接近阈值时，让模型把一段旧历史改写成摘要。问题不在"变短"，在于**改写**：摘要读起来流畅、像事实，模型随后会把**自己的摘要当成事实前提**往下推理。一个被改写的数字、一句被弱化的约束、一个被丢掉的前提，就足以让整条推理链建立在假基础上。

这件事对**对话**影响最大的是细节精度，而对**规则和记忆**影响的是**行为本身**：「结论与证据冲突时改结论」被概括成「注意结论」，就是另一条指令了，而模型无法察觉自己被改写过。

[`dsh-compaction-vcc`](https://github.com/tingfeng-droid/dsh-compaction-vcc) 用的是另一条路：**零 LLM 的对话编译**。它不调模型、不换词，只搬运原文 token；省略的部分留下 `(seq N)` 指针，配 `recall` 工具一字不差捞回来。

**两个插件靠一个开关连起来：**

| 组件 | 负责 |
|---|---|
| `dsh-compaction-vcc` | 对话保原文，省略的留 `(seq N)` 指针，可 `recall` |
| **`dsh-tingfeng`（本插件）** | 压缩之后**逐字重发**规则和记忆；给注入块打上自己的 `source.kind` |
| `elideCheckpointInjectedBodies: true` | 让压缩引擎把旧检查点里**过期的**记忆副本换成一行指针——反正本插件会注入新的 |

```
整条链路里没有摘要器 —— 上下文里没有任何文字被改写过
```

**效果**：压缩很多次之后，模型仍然能逐字引用你的规则、分得清「你实测的数」和「它推算的数」、记得哪些结论被推翻过。换成摘要式压缩，这三件事会一起塌成一段读起来很像事实的流畅文字。

**安装压缩那一半：**

```bash
dsh plugin --profile web add dsh-compaction-vcc
```

不装也能用本插件，只是压缩仍走官方摘要——长会话里规则和记忆仍会被改写。

## 三个项目，和它们为什么都坚持"原文"

三个项目各自独立，都能单独安装。它们共同的原则只有一条：**不生成、不改写，只搬原文。**

```
压缩   dsh-compaction-vcc   压缩时不调模型、不改写一个字，省略处留 (seq N) 指针
  ↓                         → 上下文变短了，被省掉的原文随时可回读
记忆   dsh-tingfeng        压缩之后把规则和记忆按原文重新注入
  ↓                         → 上下文被压缩过，不等于规则被改写过
检索   dsh-tingfeng2       跨会话找回原文；凭据形值一律打码，需要时授权回源
```

| 项目 | 解决什么 | 少了它会怎样 |
|---|---|---|
| [`dsh-compaction-vcc`](https://github.com/tingfeng-droid/dsh-compaction-vcc) | 压缩不改写原文 | 细节被模型"概括"成看似合理的说法，且无法察觉 |
| **`dsh-tingfeng`**（本插件） | 压缩后规则与记忆仍是原文 | 长会话里规则被悄悄改写成另一种意思，行为随之漂移 |
| [`dsh-tingfeng2`](https://github.com/tingfeng-droid/dsh-tingfeng2) | 跨会话检索原文 | 过去的结论找不回来，只能靠"我记得" |

一个具体的合用场景：会话跑了一整天、被压缩过十几次之后，你问"上周那条结论当时是怎么定的"——第一个保证本次会话里被省掉的原文能回读，本插件保证规则没被改写，第三个保证上周那次会话还能整段搜出来。

这套验证方法本身（14 轮红队、探针怎么摆、带着已知缺口怎么诚实收口）写在 **[红队自循环](https://github.com/tingfeng-droid/dsh-tingfeng2/tree/main/docs/red-team-loop)** 里。

## 官方插件

Starter 固定一组经过测试、各自独立版本的包。同一时间只运行一个主策略；增强在你打开之前保持关闭。

| 包 | 作用 | 默认 |
|---|---|---|
| [dsh-tingfeng-source-runtime](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/plugins/dsh-tingfeng-source-runtime/README.md) | 运行时记忆：USER.md、MEMORY.md、修订与本地存储 | 开启 |
| [dsh-tingfeng-source-documents](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/plugins/dsh-tingfeng-source-documents/README.md) | 项目档案：Markdown、检索、修订与归档 | 开启 |
| [dsh-tingfeng-source-memory-spaces](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/plugins/dsh-tingfeng-source-memory-spaces/README.md) | 记忆空间：长期证据及其 Provider | 开启 |
| [dsh-tingfeng-strategy-default-three-tier](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/plugins/dsh-tingfeng-strategy-default-three-tier/README.md) | 分层策略：运行时记忆常驻，其余按需读取 | 选中 |
| [dsh-tingfeng-strategy-general](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/plugins/dsh-tingfeng-strategy-general/README.md) | 通用策略：全部可用来源共享一份预算 | 关闭 |
| [dsh-tingfeng-strategy-auto-capture](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/plugins/dsh-tingfeng-strategy-auto-capture/README.md) | 主动记录：在回合中提示保留有用的事实 | 关闭 |
| [dsh-tingfeng-strategy-light-context](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/plugins/dsh-tingfeng-strategy-light-context/README.md) | 轻量上下文：为常驻内容设置共同上限 | 关闭 |
| [dsh-tingfeng-strategy-scoped](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/plugins/dsh-tingfeng-strategy-scoped/README.md) | 范围组合：按顺序选择来源，并限定可写子集 | 关闭 |

记忆空间 Provider：**[Mnemon Native](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/plugins/dsh-tingfeng-provider-mnemon-native/README.md)**（默认，本地，随包安装）。外部 Provider（OpenViking、Honcho、Mem0、Hindsight、Holographic、RetainDB、ByteRover、Supermemory）各自独立发布，需要时单独安装，**不在本仓库、也不随包附带**。详见 [Provider 指南](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/guides/memory-providers.md)。

## 自己动手扩展

用 `dsh-tingfeng/extension-sdk` 定义 Source 或 Strategy，通过标准插槽编写增强，或用 `dsh-tingfeng-source-memory-spaces/provider-sdk` 编写记忆空间驱动。组件还可以把自己的设置和状态卡片加入 dsh-tingfeng 的页面。你的仓库自己负责清单、依赖、测试与构建；DSH 负责安装和挂载，是否把它选为主策略是另一个独立决定。

从[插件开发指南](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/development/extensions.md)开始。新能力与新 Provider 请先在 Issue 中讨论，再提交 PR，详见 [CONTRIBUTING](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/CONTRIBUTING.zh-CN.md)。

## 数据与信任

- 运行时记忆与项目档案是本地文件，Mnemon Native 也在本地；第三方 Provider 使用各自的服务与作用域。
- 关闭组件不会删除其中的记忆，更换存储位置也不会搬移数据；需要迁移时使用 ZIP 备份。
- 技能管理的进化数据（建议、测试用例以及复盘读过的对话，机密已替换）保存在本地存储根目录，不在备份之内。来自市场的技能会被 Agent 按原文执行，安装前请先预览。
- Git 同步把同一份 Mnemon Pack 载荷以可读文件发布到你自己的仓库，另一台机器可以拉取；可以**立即同步**、在写入前**检查远端**，或按间隔**自动同步**。两台设备对同一主题写法不同时，两种写法都会保留，直到你接受并执行**记忆整理**给出的方案，见 [Git 仓库同步](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/guides/operations.md#git-仓库同步)。
- 已保存的 Provider 凭据只留在宿主上，不会被导出；但备份仍包含私有记忆，请妥善保护。
- Source 与 Strategy 是受信任的进程内 JavaScript，**不是沙箱代码**；历史记忆永远不会凌驾于当前指令之上。

[备份与恢复](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/guides/operations.md) · [安全策略](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/SECURITY.md) · [版本历史](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/releases/README.md) · [路线图](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/roadmap.md)

## 开发与验证

```sh
pnpm install --frozen-lockfile
pnpm verify
pnpm verify:plugins
```

需要 Node.js `^22.19.0 || >=24.0.0` 与 pnpm。`node scripts/serve-e2e.mjs` 会启动一个用后即弃的真实 WebUI；加上 `--docs-demo` 即可得到这些截图背后的示例项目，再加 `--live-model` 则由 DeepSeek API（读取 `DEEPSEEK_API_KEY`）真实作答。机制测试不代表模型准确率，也不代表云端 Provider 的实际表现。详见[开发与验证](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/zh-CN/development/README.md)。

## Star 历史

<a href="https://www.star-history.com/?repos=omdsh-dev%2Fdsh-mnemon&type=timeline&legend=bottom-right">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=omdsh-dev/dsh-mnemon&type=timeline&theme=dark&legend=bottom-right" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=omdsh-dev/dsh-mnemon&type=timeline&legend=bottom-right" />
   <img alt="Star 历史图表" src="https://api.star-history.com/chart?repos=omdsh-dev/dsh-mnemon&type=timeline&legend=bottom-right" />
 </picture>
</a>

## 许可证

自 2.0.0 起为分开的混合许可，见 [LICENSE](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/LICENSE)：上游作品与第三方贡献继续按 **MIT**（Copyright (c) 2026 dsh-external contributors）；本 fork 新增和修改的部分改用 **MITNA-1.0（MIT + NO ANTHROPIC）**（SPDX `LicenseRef-MITNA-1.0`），排除 Anthropic 公司、替它办事的人及其模型、产品和服务，也排除任何用 Claude、Claude Code 或其他 Anthropic 工具处理覆盖内容的人——包括在自己的私人项目中使用。不是 OSI 认可的开源协议。第三方 Provider 适用各自的许可证与服务条款，见[第三方声明](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/THIRD_PARTY_NOTICES.md)。
