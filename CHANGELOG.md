# Changelog

本文件记录每个发布版本对**使用者**有影响的变化。实现细节与踩坑记录在
[配置参考](docs/zh-CN/reference/configuration.md)、[README](README.zh-CN.md) 与提交历史里。

自 3.0.0 起，主包 `dsh-tingfeng` 与随附的 6 个子包统一为同一版本号（2.x 时期为 9 个子包，更早版本的编号规则见各历史条目）。3.0.0 起的版本要点同时收录于 docs 下的发布说明。

## 3.0.0

**精简架构与工具面：固定 7 个记忆工具、记忆写入全部改为逐字直写（不调模型改写）、默认纯本地融合检索、单一全局存储根目录，适配 DSH ≥ 0.3.0。**

### 改了什么

- **运行环境与包结构**：支持 DSH `>=0.3.0`（含 0.4.x 预发布版），不再支持 DSH 0.2.x；Node.js 要求 `>=22.13.0`。Starter 只保留主包 `dsh-tingfeng` 与 6 个子包：`provider-mnemon-native`、`source-documents`、`source-memory-spaces`、`source-runtime`、`source-skills`、`strategy-default-three-tier`；原通用策略、轻上下文策略、范围组合策略及增强包不再随附。Mnemon CLI（0.2.10）随包内置，无需全局安装。
- **固定 7 个模型工具**：`mnemon_recall`、`mnemon_remember`、`mnemon_forget`、`mnemon_link`、`mnemon_runtime_memory`、`mnemon_document_search`、`mnemon_document_manage`（文档新建并入 `mnemon_document_manage` 的 `action: 'create'`）。
- **记忆写入零模型改写**：`mnemon_remember`、`mnemon_forget`、`mnemon_link`、`/mnemon` 的写入/删除命令与网页「存入记忆」全部改为直接落库，正文逐字保真，不派 LLM 写子代理。未指定空间时写入 `default`。
- **本地融合检索**：记忆空间默认使用本地旁路 SQLite（FTS5 词法、精确标签、关系与时间等信号）做融合排序与 MMR 去重，旁路库只读打开主库；未配置向量模型或向量调用失败时回退纯本地融合结果，关闭向量时不请求本机 11434 端口。可选配置 Ollama 或 OpenAI 兼容端点做向量检索与重排（`protocol: auto/ollama/openai`）。只读检索命令带 `--readonly` 并受并发上限控制；候选先用摘要（`--brief`）初筛再补全文。
- **单一全局记忆库**：存储根固定为 `dataDir` → `MNEMON_DATA_DIR` → `~/.mnemon`。旧的 `storageScope` 与 `customPacks` 仅兼容解析并忽略（日志提示一次），旧磁盘数据不删除也不迁移。
- **移除的后台与外围模块**：后台空闲审查（`idleReview`）定时器与复盘委派、Git 仓库同步（含 GitHub OAuth 登录与 `sync` RPC 通道）、多 Provider 联邦、技能自进化/回测草案与外部技能市场均不再提供。热记忆/记忆空间写入不再要求会话先固定某个 View。保留 ZIP 导出与「安全导入」合并用于跨机备份迁移，保留手动「记忆整理」与「空间简介维护」按钮（手动点击才调用任务模型）。
- **高级运维命令包装**：提供终端包装脚本 `mnemon-advanced.cmd`（Windows）或 `.sh`（POSIX），用于通过终端执行 `show <id>` 等高级子命令（默认在 `<dataDir>/tools/mnemon-fallback/`）。
- **可选的记忆卫生功能（默认关闭）**：`shortIds` 为 `default` 空间条目维护 `Z001` 式短号（插件删除或索引重建时清理失效映射，号段 `next` 不复用）；`indexSync` 在指定文件标记区自动生成索引表（默认防抖 `debounceMs: 60000`，即 1 分钟，写盘前三道自检）；`skillGate` 拦截记忆写入与 4 个规则/记忆文件直到本会话调用过 `skill` 工具读技能。

### 升级须知

- 从 2.x 升级必须先升级 DSH 到 0.3.x / 0.4.x，并阅读 [3.0 迁移说明](docs/zh-CN/guides/migration-3.0.md)。
- 不要把包内 `cordis.patch.yml` 的 `insert` 块复制到 Profile 的 `cordis.patch.yml`；如 Profile 的 `package.json`（`dependencies` 与 `dsh.profile.bundles`）或 `cordis.patch.yml` 里还单独声明了已移除的旧策略包，请删掉对应行并重启。
- Git 仓库同步已移除：之前靠 Git 分支同步两台机器的用户，请改用插件页「存储 → 备份与迁移」导出 ZIP、在另一台机器用「安全导入」合并。

## 2.0.2

**修 2.0.1 的安装阻断：cordis 的 peer 范围放开了 0.4 宿主那一代预发布版。**

### 改了什么

- 2.0.1 把 `engines.dsh` 与两个框架 peer 放宽到 DSH `0.4.0-alpha.1` 后，从 npm 直接安装会失败（`ERESOLVE`）：
  0.4 宿主这一代需要 `@deepseek-ai/cordis@4.2.2-alpha.3`，而 2.0.1 的 cordis peer 写的是 `^4.2.0`——
  npm 的 semver 规则下 `^4.2.0` **不含任何预发布版本**，于是 npm 改装稳定版 `4.2.1`，与
  `@deepseek-ai/dsh-typert-protocol@0.4.0-alpha.1` 要求的 `~4.2.2-alpha.3` 直接冲突。
- 根包与 9 个子包的 cordis peer 从 `^4.2.0` 改为 `^4.2.0 || ~4.2.2-alpha.3`：既保留 0.2/0.3 宿主用的稳定版
  cordis，也让 npm 能为 0.4 宿主选到 `4.2.2-alpha.3`。
- 主包与 9 个子包版本统一为 `2.0.2`，主包对 9 个内部包的精确依赖同步为 `2.0.2`，
  `provider-mnemon-native` 的提供者版本声明与 `scripts/fixtures/plugin-consumer/package.json` 的 8 个内部包钉定同步为 `2.0.2`。
- 运行时代码没有改动：2.0.1 的事件迁移与工作区路径兼容修复原样保留。

### 升级须知

- 2.0.1 与 2.0.0 都仍然有效，但 **2.0.1 从 npm 安装会被上面那个 peer 冲突挡住**；跑 DSH 0.4 请用 2.0.2。
- 跑 DSH 0.3 或更早宿主的，用 2.0.0 / 2.0.1 / 2.0.2 都可以，cordis peer 范围没有收窄。

## 2.0.1

**适配 DSH `0.4.0-alpha.1`：行为不变，只跟随宿主把所监听的事件换到新名字。**

### 改了什么

- 宿主 0.4 删掉了 `agent/request-error`，一次模型请求的结束改由 `agent/request-finish` 广播，载荷里带的是归一化的结束原因 `reason`。子代理续跑纠正改听 `agent/request-finish`：只在结束原因是 `error` 或 `aborted` 且带有失败详情时读取 `reason.failure`，正常结束（`stop`、`tool-calls`、`max-tokens`）以及没有失败详情的结束直接交给下一个监听器。
- 纠正行为原样保留：适配器在派发前以 `MALFORMED_RESPONSE` 拒绝 `mnemon_subagent_result` 时，每个子代理只纠正一次（含末尾多余字符的专门指引）；无用户查询（`no user query found in messages`）的拒绝仍从第 2 步起每个 `turn:step` 只纠正一次；成功时都是追加一条 `user/message` 并返回 `{ kind: 'retry' }`。监听器仍挂在瀑布链最前（`{ prepend: true }`）。
- 兼容 DSH 0.4 的工作区记录变化：0.4 把目录路径从工作区记录的 `path` 字段移到了它的默认环境（`defaultEnvironmentId` + `workspaceRegistry.environments.mainDirectory`）。新增 `workspaceDirectoryPath` 统一取目录——旧宿主仍给 `path` 时优先用它，0.4 则读默认环境的主目录；取不到时返回 `undefined` 让调用方回退，不再对 `undefined` 调 `resolve` 而抛 `The "paths[0]" argument must be of type string`。`runtime`/`rpc`/`view-rpc`/`lifecycle` 里原先裸读 `workspace.path` 的地方都改走它，记忆系统状态页因此在 0.4 上能正常加载。客户端投影（`WorkspaceView`）在 0.4 仍带 `path`，前端无需改动。
- 支持范围追加 DSH `>=0.4.0-alpha.1 <0.5.0-0`：主包 `engines.dsh` 与两个框架 peer（`@deepseek-ai/dsh-app-boot`、`@deepseek-ai/dsh-typert-protocol`）都在原有范围后追加这一段，旧版本段原样保留。子包的 `dsh-tingfeng` peer 范围、各包 `license` 与许可正文不动。
- 主包与 9 个子包版本统一为 `2.0.1`，主包对这 9 个子包的精确依赖同步为 `2.0.1`，`provider-mnemon-native` 的提供者版本声明与 `scripts/fixtures/plugin-consumer/package.json` 的 8 个内部包钉定同步为 `2.0.1`。
- 仓库内开发依赖更新到 DSH `0.4.0-alpha.1`（`@deepseek-ai/cordis` 到 `4.2.2-alpha.3`），并移除了 8 个在 npm 上已不存在的旧外部 provider 的 `devDependencies` 钉定（其 1.0.1 从未发布，测试夹具的 import 本来就找不到）。

### 升级须知

- 2.0.0 仍然有效，它只是面向上一代宿主（DSH 0.3.0）的发布；本版没有改动 2.0.0 的许可条款，只做宿主适配与版本号递增。
- 运行在 DSH 0.4.0-alpha.1 上的 profile，其 `@deepseek-ai/cordis` 需要是 `4.2.2-alpha.3` 这一代，`@deepseek-ai/dsh-typert-protocol` 到 `0.4.0-alpha.1`。
- 锁文件已按 0.4 开发依赖重新解析；若在其他机器上 `pnpm install --frozen-lockfile` 报不一致，请在有网环境重跑 `pnpm install --lockfile-only`。

## 2.0.0

**只换许可的版本：代码逻辑不变，许可改为“上游保留 MIT、本 fork 新增和修改的部分用 MITNA-1.0”。**

### 改了什么

- 根目录与 9 个插件子包的 `LICENSE` 换成**分开的混合许可**：源自上游 `omdsh-dev/dsh-mnemon` 的作品与贡献继续按 MIT（原版权行保留）；本 fork 新增和修改的部分改用 **MITNA-1.0（MIT + NO ANTHROPIC）**，是 [MITNC-1.0](https://github.com/the-shop/mitnc) 的定制修改版（SPDX 自定义标识 `LicenseRef-MITNA-1.0`，不是 OSI 认可的开源协议）。
- MITNA-1.0 除了排除 Anthropic 公司及其关联方、替它办事的人、它的爬虫/训练与评测管线/模型/产品/服务外，**还排除任何用 Claude、Claude Code 或其他 Anthropic 模型、产品或服务处理本 fork 部分的人——包括在自己的私人项目里、为个人学习、业余爱好或研究使用**。换用非 Anthropic 的工具不受影响。
- 主包与 9 个子包的 `package.json`：版本号统一升到 2.0.0，`license` 改为 `SEE LICENSE IN LICENSE`；子包对 `dsh-tingfeng` 的 peer 范围追加 `|| ^2.0.0`；主包对 9 个子包的精确依赖改为 `2.0.0`。
- `provider-mnemon-native` 的提供者版本声明由 1.0.1 同步为 2.0.0；`scripts/fixtures/plugin-consumer/package.json` 的钉定版本同步为 2.0.0；锁文件根 importer 的 9 处 `0.12.17` 旧 pin 一并更新为 2.0.0。
- 中英文 README：许可徽章换成 `MITNA-1.0`；顶部「上游与许可」与文末「许可证」改为混合声明；`tests/docs.spec.mjs` 的徽章路径断言同步。

### 升级须知

- **主版本号升到 2.0.0 是因为许可变了**，安装或打包工具会从包清单读到新的许可标识；运行行为与 1.0.2 相同。
- 装法不变；旧的 1.0.2（MIT）仍可继续使用，但从 2.0.0 起新方向按新条款走。
- `pnpm-lock.yaml` 仅同步了根 importer 的 9 个 specifier（未重新解析外部依赖）。若 `pnpm install --frozen-lockfile` 报告锁文件不一致，请在有网环境重跑一次 `pnpm install --lockfile-only`。

## 1.0.2

**修「读了技能还是写不进记忆」。**

### 症状

记忆写入门禁（`skillGate`）拦住写记忆，模型按提示读了 `memory-curator` 技能后**仍然写不进去**，
换个回合又被拦一次。用户的原话：「门禁应该是只拦你一次才对，你加载技能之后就可以写了，但他现在不给你写。」

### 原因

宿主一个用户消息会产生**多个 turn**——`dsh-agent-loop` 的 `kick()` 是 `while (await this.turn())`，
inbox 里还有待处理消息就会开下一个 turn。而旧门禁在每个 turn 重新武装 ⇒ **模型每跑一轮循环就重新拦一次**，
读一次技能只管当前那个 turn。

实测日志（同一会话）：

```
turn=74 step=10  mnemon_remember   ← 被拦
turn=74 step=11  skill             ← 读技能
turn=74 step=16  mnemon_remember   ← 放行 ✓
turn=75 step=5   mnemon_remember   ← 又被拦 ✗（新 turn 重新武装）
turn=75 step=6   skill             ← 再读一次
turn=75 step=7   mnemon_remember   ← 放行 ✓
```

### 修法

判据从「按 turn 重新武装」改成「**读到技能就放行**」：宿主会话事件里出现 `tool/call` 且工具名是 `skill` 时，
门禁即置位，此后不再拒绝任何写。「每 turn 拦一次」保留为**兜底**（技能工具不可用或事件没送到时，
至少拦一次让模型知道要先读技能）。

### 影响

只影响**开着 `skillGate` 的 profile**（本机开着）。关着门禁的 profile 行为不变。
不涉及任何数据格式或记忆内容。

---

## 1.0.1

首个稳定版。**主版本号跳级是有意的**：DSH `0.3.0-rc.1` 与 `0.2.x` 不兼容，这个包不再假装一份代码同时服务两代。代码内容与 0.12.17 相同。

**升级前必读第一条**：框架依赖没对齐时，应用能启动、但每个会话都打不开。

### 升级须知

- **从 0.2.x 升到 0.3.0 要多做一步。** profile 的 `package.json` 里
  `@deepseek-ai/cordis` 必须到 `4.2.0`、`@deepseek-ai/dsh-typert-protocol` 必须到
  `0.3.0-rc.1`。宿主的兼容门禁只读 `engines.dsh`，**不会替你发现这个问题**；症状是
  界面正常、但所有对话显示不可用、新建对话报错。旧版本残留的 `4.1.0` /
  `0.2.2-rc.2` 就是这种状态。
- 子包对主包的 peer 声明改为 `^0.12.2 || ^1.0.0`，装过 0.12.x 的环境升级时不会被判成
  依赖不满足。

### 移除

- **后台自动复查（idle review）整个删掉。** 它会在空闲时自己醒来、自己写记忆，而没有人
  检查写对没写对。定时唤醒的方法与调度一并移除，`idleReview.enabled` 默认 `false`。
  由你点按钮触发的复查入口**保留**，只是不再自己启动。

### 修复

- **0.3.0 恢复子代理后，记忆工具不再越权可用。** 0.3.0 恢复已结束的子代理时不再发
  `agent/created` 事件，改发 Activation，原来靠那个事件挂的守卫因此失效，被恢复的子代理
  仍能读写记忆。现在改从子代理自己的上下文挂守卫，并且只拒绝**已经结束过一次**的子代理。
- **Windows 上 28 个测试原本就失败。** 测试夹具是 LF 换行，`core.autocrlf=true` 检出时
  变成 CRLF，断言逐字节比较就对不上。现在读入时统一换行符。
- **发布校验认不出 0.3.0 的客户端子路径。** 0.3.0-rc.1 给组件包新增了 `./client` 导出并把
  浏览器组件搬了过去（0.2.2 只有根导出），校验脚本的白名单没跟上，导致发布校验直接失败。
  现在两个名字都允许。

### 测试

- 0.3.0 改了两处宿主行为，测试跟着适配：父任务转来的提示词来源从 `user` 改成
  `agent-message`；PTC 子调用改记在 `tool/ptc-dispatch` 会话事件里，不再进 `tools/result`。
- 修掉一处测试自身的死循环：脚本化假模型按步数返回，调用顺序变了之后一直返回同一个
  未执行的工具，导致无限重试。现在有步数上限，超了直接报错并带上消息角色序列。

## 0.12.17

被 1.0.1 取代（代码相同，仅版本号跳级）。以下为当时的记录。

适配 DSH `0.3.0-rc.1`，并删掉后台自动复查。

## 0.12.15

子代理交回结果时**多写一个 `}` 就整次白费**，以及 Windows 上原本就失败的 28 个测试。

### 修复

- **子代理交结果被适配器拒绝时，现在会拿到一次纠正请求。** 模型内容全对、只多写一个
  右花括号时，整次写入白费且不留痕迹。新增纠正请求明确写出括号精确配对：以数组结尾时是
  `]}}`，绝不是 `]}` 或 `]}}}`；适配器报告「合法 JSON 之后有多余字符」时，纠正请求会专门
  提示不要多写括号。
- **子代理失败详情不再带出它写了一半的正文。** 适配器在报错里回显的 `Received arguments:`
  整块现在被剥掉 —— 那里面可能是技能正文或其他不该出现在错误信息里的内容。
- **Windows 上索引可能静默写不进去。** 写索引时临时文件的目录是用 `/` 扫描出来的，Windows
  路径找不到分隔符就退化成当前工作目录；当前目录和索引文件不在同一个盘时 `rename` 报
  `EXDEV`，索引停在旧版本而没有任何报错。现在按平台正确解析目录。

### 新增

- **`~/.dsh/tingfeng-result-diag.log`** 记录每一次被拒的交结果提交（只记失败首行，不记参数），
  让「交结果被拒」与「子代理根本没试」可以区分。

## 0.12.14

冷库索引的三处静默失败。它们的共同症状是：**索引不更新，而没有任何地方说为什么。**

### 修复

- **描述与标题只差一个标点时，重复检查判不出来。** `blockProblem` 用严格相等比较
  「一句话」列和标题，而模型被要求复述时返回的是标题加一个句号，于是 `甲` 与 `甲。`
  被当作不同内容全部放过。这道检查此前等于不存在，索引里长期留着复述标题的行。
  现在比较前会去掉两侧的尾部标点与空白。同一个坑在 handle 列犯过一次（`—` 与
  `` `—` ``），这是第二次。
- **模型只答标题时改用小标题，而不是让整块索引作废。** 上一条修好后，一次偷懒的
  答案会让 `blockProblem` 拒绝整个块，其余每一条的更新一起丢掉。`describe` 现在
  在摘要与标题相同时退回小标题抽取，一条坏描述不再连累全表。
- **索引构建失败不再无声无息。** `ColdIndexSync` 一直有一个 `onError` 选项，而构造
  处从未传入。`execute` 按设计吞掉异常（记忆写入不该因为索引失败而失败），于是失败
  在下游没有任何痕迹。现在接上了，失败会打一行 warn，并保留上一版索引。
- **给新条目分配短编号失败时也说一声。** 那处 `catch {}` 是空的。编号分配失败本身
  不该阻止索引生成，但结果是索引里出现一列 `—`，而那正是读者唯一能看到的症状。

新增 5 个测试覆盖上述形状，其中一个是「模型只答标题」的真实输出。

## 0.11.0


三项机制属于同一个目标：**让「该查冷库」「该同步索引」不再依赖模型记得。** 三项均默认关闭。

### 破坏性变更

- **移除 `coldLibHint` 关键词提醒机制。** 它只在命中领域词时追加一行「先查冷库」提示，
  从不拦截或改写任何内容，但它的关键词表是**机器相关**的：两台机器互相推送会覆盖对方的
  领域，内置表也只适用于中文 profile。
  移除内容：`src/host/coldlib-hint.ts`、`coldLibHint` 配置块
  （`enabled` / `rules` / `exclusions`）、`tests/coldlib-hint.spec.ts`。
  **升级注意**：`coldLibHint` 已不在 schema 内，请从 profile 的 `cordis.patch.yml` 删掉该块。
  留着不报错（loader 忽略），但严格配置校验会失败。

### 新增：冷库短编号（`shortIds`）

Mnemon 用 36 位 UUID 寻址条目，而 CLI 没有 update —— **改写就是新行加软删除旧行，UUID 必变**。
短编号给每条一个 `Z001` 式把手，**指向当前行而非稳定身份**：改写换新号、删除作废，
号码永不回收（复用会让旧对话里的 `Z015` 指到别的条目）。

检索工具在常规检索前先认编号，命中即精准取回（`mode: handle`、`score: 1`）；
认不出或查不到**退回常规检索**，不报错也不返回空。

编号表存于 `<存储根>/short-ids.json`，位于 Packs 与 Git 同步之外。

**已知边界**：编号只在插件工具内有效。`mnemon` 是第三方 CLI，不认识编号，直接跑命令行
仍是普通词法检索。批量与脚本化请继续用锚词。

### 新增：冷库索引生成（`indexSync`）

库变动后重写索引文件中两个标记之间的部分，标记外的手写章节原样保留。写入按**静默期**
推迟：一轮整理改六次只写一遍。`provider: none` 不调用任何模型。

**写盘前三道自检**，任一不过就**完全不写**并保留旧索引：条数守恒、编号不为空、
摘要不复述标题。理由：索引是每轮注入的，**旧索引会被下次成功运行修好，坏索引会一直
重复给模型**。

`provider: ollama` 但服务未启动时每次要等满超时（约 20 秒）才降级；无本地模型的机器
请显式写 `none`。

### 新增：写入闸门（`skillGate`）

技能只有被 `skill` 工具展开才进上下文。一条写在记忆里的「写之前先读技能」实测执行率 39%。
闸门把「记得做」换成「不做就写不了」：**每回合拦第一次写，第二次放行**。

- 只拦写，检索与查看永不拦
- 只拦四个文件（运行时记忆的两份投影、两份规则文件），其他路径照写
- 命令行也管，**判据是目的地**：`cp 索引 /tmp/bak` 放行，`echo x > 索引` 拦截

**已知边界**：通过解释器表达式或辅助脚本写入绕得过去。解析任意程序的写入目的地做不到，
而每放宽一次就多一次对读取的误拒。

### 修复

- **短编号接进 `mnemon_recall`**：此前编号只被分配、只写进索引页，**没有任何检索入口**，
  搜 `Z015` 走的是普通词法，拿回一堆不相干的东西。功能只做了一半。
- **编号大小写不敏感**：`z016` 与 `Z016` 指向同一条。前缀含正则元字符时不再被当量词。
- **闸门改看写入目标**：此前按「命令里是否出现文件名」判断，导致备份索引这类常规动作被拒。
- **闸门 Windows 侧**：`Get-Content -Path`、`Select-String -Path`、`Test-Path` 不再被误拦；
  `Copy-Item`/`Move-Item` 拷进来、`WriteAllText` 不再漏拦。`-Path` 是否为目的地由动词决定。
- **闸门多行脚本**：重定向取目的地时空白用了可跨行的模式，多行脚本里前一行的 `>` 会取到
  后一行的路径，备份被误拦。
- **产品名**：`locale/zh.json` 的标题仍写着 fork 上游的名字，已在插件市场可见处改回本包。

### 包与工程

- 主包与 18 个官方插件版本拉齐为 `0.11.0`，主包对子包的依赖固化为精确版本。
- 修复四处使发布校验无法通过的缺陷：`npm pack --json` 输出格式、包内容判据漏认 `plugins/`
  前缀、包体积上限、`workspace:` 开发依赖未在打包时剥离、以及增强 Entry 的 id 拼写错误
  （导致「三个增强同时启用」这项校验从未真正加载过它们）。
