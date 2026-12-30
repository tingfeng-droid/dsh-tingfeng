# Web、Headless、工具、命令与 RPC

**简体中文** | [English](../../en/reference/interfaces.md) | [文档中心](../README.md)

本页是集成参考。日常使用请先看 [Sidebar 与对话交互指南](../guides/ui-guide.md)。

## 记忆空间命名与兼容性

产品统一使用**记忆空间（memory space）**。Source 导出 `MemorySpace`、`MemorySpaceView`、`MemorySpaceCatalog` 及对应的请求和元数据类型；已发布的 `MemoryBody*` 类型作为弃用别名保留，数据形状不变。

既有 v0.5.x 标识，如 `body-directory`、`memoryBodyId` 和 `memoryBodyIds`，仍表示记忆空间。为兼容已安装的工具、Source 页面、Provider 适配器和持久化的 Document/Pack 来源信息，这些标识保持稳定；`.dsh-memory-bodies.json` 文件名与其中的 `bodies` 字段也继续保留。术语调整不会重命名用户创建的空间、修改 ID、移动数据库或改变访问授权。

## 用户界面入口

| 入口 | 默认 | 说明 |
|---|---:|---|
| Sidebar | 是 | 左侧栏的“记忆系统”工作台：状态、运行时、档案、记忆空间 |
| 会话标签页 | 否 | 在会话内打开同一工作台，跟随所属会话的工作区上下文 |
| 本回合记忆 | 是 | 已完成回合下方的记忆工具摘要；展开后可跳到对应页面 |
| 存入记忆 | 是 | 已定稿助手回复旁的操作；确认后调用 `supervise`，Host 将候选逐字机械直写到 `default` 记忆空间并返回落定回执，不启动任务 Agent，也不做 LLM 改写 |
| 插件页中的 dsh-tingfeng 页面 | 是 | 记忆组合、组件页面、存储、界面与备份 |
| `/mnemon` | — | 对话命令入口 |
| 模型工具 | — | Root Agent 的结构化读写入口 |

`displayMode` 选择 `sidebar`（默认）或 `builtin`（会话标签页）；`tabEnabled` 控制所选入口是否显示。会话标签页跟随所属会话的工作区上下文，不展示 Sidebar 的工作区选择控件。对话内两个快捷入口在**界面**中分别开关，通过 `mnemon-ui` 设置命名空间保存为 `conversationInteraction`。

## Profile 能力面

| 能力 | Web | Headless |
|---|---:|---:|
| 运行时上下文与生命周期提示 | 是 | 是 |
| 模型工具与独立任务 Agent | 是 | 是 |
| 以会话 cwd 作为工作区上下文（供档案/sourcePaths 与保留的任务 Agent 使用；存储固定单一全局根） | 是 | 是 |
| Sidebar / 对话操作 | 是 | 否 |
| Host 到客户端 RPC | 是 | 否 |

Headless 会获得完整模型工具面。它把命令行任务作为普通用户消息提交，不提供交互式斜杠命令分发；Agent 进入 idle 前已经完成的显式和模型引导写入会持久化。

模型工具、生命周期 hook 与系统调度都使用 `automatic` trigger；Web/RPC 中由用户直接发起的数据面操作使用 `manual` trigger。因此把某层设为 `manual` 会保留人工管理能力，同时拒绝模型工具和自动投影。`memory-system` 与 `status` 属于控制面观察，即使某层关闭也仍可读取。

## 模型工具（3.0 固定 7 个）

主 Agent 只注册 7 个模型工具，每个工具的操作参数做严格校验（拒绝未声明的额外字段）。旧版通用 View 工具与 9 个已退役工具名见[3.0 迁移说明](../guides/migration-3.0.md#retired-tools)，不再出现在模型工具列表与引导提示词中。

| 类别 | 工具 | 说明 |
|---|---|---|
| 只读 | `mnemon_recall` | 跨已激活 Memory Space 检索冷库记忆，支持按 `memoryBodyIds` 限定空间 |
| 只读 | `mnemon_document_search` | 检索项目档案（Documents），只返回有界片段 |
| 写入 | `mnemon_runtime_memory` | 写入运行时记忆（USER.md / MEMORY.md） |
| 写入 | `mnemon_document_manage` | 档案管理：`action: 'create'`（含 `title`、`content`）或 `'update'`（含 `id`）在当轮 Source 写入提案内执行；`action: 'archive'`（含 `id`）走机械管理通道 |
| 写入 | `mnemon_remember` | 机械直写冷库记忆：正文逐字节原样保存、不拆条不加备注；未指定 `memoryBodyId` 时固定写 `default`；已停用或不存在的空间直接报错不自动开启 |
| 写入 | `mnemon_link` | 机械直写建立两条记忆之间的关联（必填 `sourceId`、`targetId`） |
| 写入 | `mnemon_forget` | 机械直写删除记忆并释放对应短号（可指定 `memoryBodyId`，默认空间之外不触碰默认短号索引） |

### 机械直写与短号收尾

- 三个冷库写工具（`remember` / `forget` / `link`）不派 LLM 写子代理改写内容，直接经 `SourceSession.mutate` 管理通道提交到 `Memory Spaces` Source，并返回紧凑变更回执（不含正文、`snapshot` 或大段路径）。
- 写入 `default` 时分配 Z 短号并触发索引防抖回调（`indexSync.debounceMs` 默认 1 分钟即 60000 ms）；写入非 `default` 空间不分配 Z 短号、不触发 default 索引回调。删除记忆成功提交后释放对应空间短号并触发回调。
- 高级空间管理（建空间、改名、启停、合并等）在网页「记忆空间」页操作；需要完整正文或批量管理时可在终端运行插件生成的 CLI 包装脚本（见 `cliFallback`）。模型引导提示只给一两行包装脚本用法提示，不含任何已退役工具名。


## 工具准入建议

- **运行时**：明确偏好、稳定项目约定、环境事实和高频经验。
- **档案**：具有完整结构和理由的设计、调查、流程、复盘或交接。
- **记忆空间**：需要跨任务保留，或适合图关系与深召回的稳定事实、决策和洞察。
- **跳过**：问题、猜测、临时进度、完成日志、原始输出、秘密和可轻易从仓库重新发现的普通事实。

`mnemon_forget` 是破坏性语义操作；只有用户明确要求，或内容已确认错误 / 过时时才应执行。宿主通过把该工具排除出自主 worker 的白名单来强制这一点；用户明确要求时主代理仍可调用。

## 模型工具与 Mnemon CLI

模型工具通过插件内置的 Mnemon CLI（或 `cliPath` 指定的自定义路径）访问冷库；管理员也可以在终端运行同一个 CLI，或运行插件生成的包装脚本：

| 目的 | 模型工具 | 终端命令（在仓库根目录或任意终端执行） |
|---|---|---|
| 检索冷库 | `mnemon_recall` | `mnemon search "<query>" --data-dir <数据目录>` |
| 查看一条完整记忆 | 不暴露（避免把长正文塞回上下文） | 包装脚本 `show <entry-id>` |
| 写入记忆 | `mnemon_remember` | 包装脚本 `remember "<text>"`（默认写 default） |
| 建立关联 | `mnemon_link` | 包装脚本 `link <source-id> <target-id>` |
| 删除记忆 | `mnemon_forget` | 包装脚本 `forget <entry-id>` |
| 查看状态与空间列表 | 网页状态页 / `/mnemon status` | `mnemon status --data-dir <数据目录>`、`mnemon store list --data-dir <数据目录>` |
| 空间管理（建/改名/启停/合并） | 网页「记忆空间」页 | 网页操作或包装脚本 `store ...` |

包装脚本路径与开关见[配置参考](configuration.md)。默认内置 CLI 开箱即用，无需全局安装 Mnemon CLI。


## `/mnemon` 命令

```text
/mnemon
/mnemon status
/mnemon recall <查询>
/mnemon related <完整记忆 ID>
/mnemon remember <内容>
/mnemon forget <精确 ID>
```

- 空 `/mnemon` 等价于 `status`。
- `status` 是确定性读取，不启动模型。
- `recall`、`related` 通过命令所在 live Agent 的限定 Source 路由直接读取，不启动 worker；`remember`、`forget` 由 Host 机械写入 `default` 记忆空间（`commands.ts:87-105`，`runMechanicalMemoryMutation`），不启动任务 Agent，也不经过 worker 摘要。
- 命令 recall 最多返回 10 条。
- `forget` 必须接收一个不含空格的精确 ID。
- `forget` 仅在收到 `forgotten` 回执时报告删除成功；跳过、失败或未确认的结果返回错误并附操作结果摘要。

## 界面注册

Mnemon 在 DSH 中展示的一切都注册到 DSH 自己的界面区域。对话内的注册都是增量的，不替换 DSH 官方渲染。

| DSH 区域 | 注册 | 行为 |
|---|---|---|
| `conversation.chat.turnTail` | list，`id=dsh-tingfeng/turn-tail` | 通过 `turn-activity` 汇总完成回合中的 `mnemon_*` 调用，以及工具活动元数据中每次调用读到或写入的内容；无活动或未完成回合不渲染 |
| `conversation.chat.assistant-actions` | list，`id=mnemon-save` | 通过 `assistant-message` 读取已定稿文本；确认后调用 `supervise`，把候选逐字机械写入 `default` 记忆空间 |
| `conversation.session.header.lineage` | DSH 官方条目的低优先级副本 | 任务 Agent 会话页眉只统计该 Agent 自己的 token，不含其 fork 来源的日志 |
| `plugins.bundle.config` | keyed，`dsh-tingfeng` | 插件页中 dsh-tingfeng 页面上的全部配置 |
| `plugins.row.config` | keyed，`dsh-tingfeng#<row>` | 每个随包组件的行打开的页面，含该组件注册的设置 |
| `plugins.detail.actions` | list，`id=dsh-tingfeng/open-workspace` | 从插件详情页打开记忆系统 |

技能管理是工具组件，页面位于记忆系统的 **工具** 组；不存在单独的技能侧边栏入口。

Mnemon 自己声明两个 keyed 区域，都以组件包名为键：`mnemon.component.settings` 渲染在该组件的页面上，`mnemon.component.status` 是它在状态页上的卡片。官方组件与第三方组件都通过这两个区域注册，见[插件开发](../development/extensions.md)。

`assistant-message` 读取的候选可编辑，长回复会按界面上限截取；确认后调用 `supervise`，Host 将候选逐字机械写入 `default` 记忆空间并返回落定回执，不启动任务 Agent。

## 工作区路由

Web 工作台请求携带 `sessionId` 和可选 `workspaceId`。Host 只接受 `workspaceRegistry` 已登记的 ID：

- 确定性读取与人工维护可以路由到 `workspaceId` 指定的查看工作区（workspace context），它不是存储根目录；
- Agent、工具、命令和生命周期使用 `sessionId` 对应的工作区上下文；
- `status.workspaceContext` 返回 selected / effective 工作区路径与 `aligned`；
- 工作台发起的独立任务 Agent 使用查看工作区，不要求当前主会话与其对齐；对话工具仍使用所属会话的 cwd 和本轮 View，不借用工作台的查看上下文。

Headless 等没有 Web 工作区目录的 profile 不提供任意查看目标；Agent 执行以 session cwd 作为工作区上下文，存储固定为单一全局根目录。

## RPC 通道

RPC 是 DSH Host 与插件客户端之间的内部桥，不是稳定外部 HTTP API。页面与组件插件应使用 `dsh-tingfeng/client` 提供的限定范围客户端，见[插件开发](../development/extensions.md)。

| 通道 | 承载 | 远程页面 |
|---|---|---|
| `/dsh-tingfeng-read` | 状态、目录、检索与对话读取 | 允许 |
| `/dsh-tingfeng-activation` | 开关单个记忆空间 | 允许 |
| `/dsh-tingfeng-write` | 其余所有 mutation | 需要 `remoteAccess: trusted-host` |
| `/dsh-tingfeng-pack` | 备份导出与导入 | 需要 `remoteAccess: trusted-host` |
| `/dsh-tingfeng-sync` | Git 仓库同步：配置、推送、预览与拉取 | 需要 `remoteAccess: trusted-host` |
| `/dsh-tingfeng-review` | 合并记忆的整理建议、审查意见，以及执行已接受的方案 | 需要 `remoteAccess: trusted-host` |
| `/dsh-tingfeng-settings` | Host 与界面设置 | `get` 允许；`mutate` 需要 `remoteAccess: trusted-host` |
| `/dsh-tingfeng-view` | 记忆组合读取 | 允许 |
| `/dsh-tingfeng-view-settings` | 保存记忆组合、安装组件 | 需要 `remoteAccess: trusted-host` |

回环页面直接调用这些通道，由 DSH 浏览器会话认证。远程页面经 DSH API Gateway 到达同一组处理器：通道 `/api`，endpoint 为 `dshMnemon/read`、`dshMnemon/activation`、`dshMnemon/write`、`dshMnemon/pack`、`dshMnemon/settings`、`dshMnemon/view`、`dshMnemon/viewWrite`、`dshMnemon/sync` 与 `dshMnemon/review`。Gateway 负责 Host/Origin 校验、浏览器配对与响应封装；Mnemon 只额外施加上表中的 `remoteAccess` 授权，并在启动时确定。见[远程管理](../guides/operations.md#远程管理)。

Gateway 通过 Mnemon 在 `dshMnemon` 命名空间下的 `mnemonRemote` Typert 服务到达这些处理器，其命名远程方法为 `read`、`activation`、`write`、`pack`、`settings`、`view`、`viewWrite`、`sync` 与 `review`。缺少该授权时，`write`、`pack`、`sync`、`review`、`viewWrite` 与 `settings` 的 `mutate` 会返回 `remote Mnemon management requires remoteAccess: trusted-host`；`read`、`activation`、`view` 与 `settings` 的 `get` 不需要。

### 读通道

| Endpoint | 行为 |
|---|---|
| `status` / `status-summary` | 服务、版本、生命周期、档案、存储与工作区上下文及当前 Memory System 描述符；`status-summary` 不等待任何 Provider I/O |
| `memory-system` | Serving/候选评估、脱敏 Source 实例描述符与当前参与配置 |
| `versions` | Mnemon CLI 与 dsh-tingfeng 的当前 / 最新版本和安装来源 |
| `task-agent-models` | 独立任务 Agent 可用的模型 |
| `runtime-memory` | 运行时快照 |
| `documents` / `document` / `document-search` | 档案目录、正文与确定性搜索 |
| `graph` / `bodies` / `body-directory` | active 多空间图谱投影、含 Provider 能力的记忆空间目录与快速目录投影 |
| `body-reconnect` | 清除短期健康状态并刷新单个记忆空间，不修改持久数据 |
| `provider-services` | 脱敏的 Provider 服务目录；可包含已配置的凭据字段名，绝不包含凭据值 |
| `embedding-status` | Mnemon 嵌入模型与可用性，以及每个 Mnemon Native 空间的向量覆盖率和合计 |
| `list` / `entities` | 内容列表与实体聚合 |
| `search` / `agent-search` / `related` | 直接检索、证据回答与关系遍历 |
| `turn-activities` / `turn-activity` | 会话或单回合的记忆工具活动 |
| `assistant-message` | 按 messageId 读取已定稿助手文本 |
| `source-management-catalog` / `source-management-read` / `source-assistance` | 通用 Source 管理：实例目录、声明的读取操作与只读辅助检索 |

### 激活通道

`/dsh-tingfeng-activation` 的请求 schema 比写通道更窄。`body` endpoint 只接受 `memoryBodyId`、布尔值 `active` 和常规 session / workspace 路由字段；`source-assistance` 以经确认的 `activation` 操作接受同样两个字段，仅作用于 Memory Spaces 实例。两者只控制记忆空间是否参与 DSH 读取与路由，不接受元信息、Provider 连接、凭据、删除或持久记忆 mutation。只读模式会在 Host 边界拒绝。

### 写通道

| Endpoint | 行为 |
|---|---|
| `runtime-memory` | 运行时记忆修改 |
| `document` | create / update / archive |
| `supervise` | 将候选逐字机械写入 `default` 记忆空间并返回落定回执（不启动任务 Agent，不调用模型） |
| `remember` / `link` / `forget` | 长期语义写入、关系与软删除 |
| `body-create` / `body-update` / `body-delete` / `body-merge` | 创建或连接、编辑、确认后的 Native 删除或远程断开，以及合并记忆空间 |
| `body-metadata-maintain` | 由任务 Agent 刷新 1 到 20 个 active 记忆空间的名称与说明 |
| `provider-service-update` | 更新单个 Provider 服务；凭据仅在 Host 保存，响应脱敏 |
| `embedding-fill` | 为一个 Mnemon Native 空间补齐缺少的向量，使用 Host 的存储根目录与嵌入设置；最多运行一分钟，每步最多十秒，返回补齐与仍缺少的数量 |
| `source-management-mutate` / `source-assistance` | 通用 Source 管理 mutation，以及按 Source 当前修订确认的 Host 辅助操作。技能管理使用确定性的 Host/Source 本地文件管理操作，不经过任务 Agent：读操作 `overview`、`read`、`file`、`trash-preview`、`preview`、`staged`、`staged-file`；写操作 `save`、`invocation`、`rename`、`rollback`、`remove`、`restore`、`purge`、`empty-trash`、`stage`、`install`、`discard-staged`（`src/host/rpc.ts:570-571,579`） |
| `version-update` | 更新明确组件；Host 固定命令与参数 |

`provider-services` 通过读通道返回脱敏目录。设置编辑器只知道哪些凭据字段已经配置；保存新的值或显式清除字段，不回读已保存的凭据值。

`writeEnabled=false` 时激活通道与写通道仍保持注册，但所有 mutation 都在 Host 边界拒绝。浏览器也会根据 Host settings snapshot 在传输前禁用 mutation 控件。

### 备份通道

| Endpoint | 行为 |
|---|---|
| `target` | 当前有效根、范围，以及“默认位置”对应的默认根 |
| `export` | 导出完整、带 manifest 与 SHA-256 校验的 ZIP |
| `inspect` | 解析并校验待导入 ZIP，返回组件与占用预览 |
| `import` | 把 ZIP 安全合并到当前有效根；只读模式拒绝。结果里的 `runtime` 回报合并新增了几条、又有几条因为本机记录过删除而留在原处，可选 `revive: true` 表示这次导入推翻这些删除 |

备份包含私有记忆；调用方必须把已认证 DSH 浏览器会话视为完整 Host 权限，并单独保护导出的归档。

### 同步通道

| Endpoint | 行为 |
|---|---|
| `status` | 镜像路径、已配置的仓库、分支、远端目录、`hasToken`、`credentialSource`、`credentialLogin`、远端可达性与最后一次提交；只读 |
| `configure` | 保存仓库地址、分支、远端目录、token 与提交身份；响应把 token 换成 `hasToken` 与 `credentialSource`。分支或远端目录传空会恢复该字段的默认值，提交者传空则使用本机 Git 身份 |
| `push` | 把完整的 Mnemon Pack 载荷导出到镜像，提交并推送分支；需要 `confirmed: true` |
| `preview` | 读取远端 manifest 与 SHA-256 清单，报告哪些组件与本地不同；只读 |
| `backups` | 由新到旧遍历分支历史，用该提交携带的 Pack manifest 说明每次备份：提交号、说明、时间、发布它的机器、推送时间与组件摘要。可选 `limit` 限制返回条数，`truncated` 表示分支上还有更多；manifest 读不出来的提交会被跳过；只读 |
| `diff` | 逐条比较本地载荷与分支载荷：两侧的导出时间、条目数与机器，只在本机的条目、只在远端的条目、共有条数，`heldBack` 表示远端持有、却被本机自己的墓碑挡住的条数，以及分支记录、而本机尚未执行的删除；只读 |
| `pull` | 通过与“导入 ZIP”相同的校验与导入器合并远端载荷；需要 `confirmed: true`，并接受一次性可选参数 `components` 与 `revive`——后者推翻本机记录过的删除，让被挡住的远端条目这次真的写入 |
| `github-status` | 当前 Host 是否挂载了凭据存储、是否已登录账号、该存储是否可写、账号名与 scope，以及待完成的设备码；只读 |
| `github-start` | 向 GitHub 申请设备码，返回设备码、验证地址与轮询间隔；需要 `writeEnabled: true` |
| `github-poll` | 按 GitHub 要求的节奏询问一次浏览器步骤是否完成，成功时保存凭据；需要 `writeEnabled: true` |
| `github-cancel` | 放弃待完成的设备码流程，不动已保存的凭据；需要 `writeEnabled: true` |
| `github-signout` | 删除已保存的凭据；需要 `writeEnabled: true` |
| `github-repositories` | 列出已登录账号可推送的仓库，最近更新的在前；只读 |
| `github-create` | 在已登录账号下新建公开或私有仓库并回读；需要 `writeEnabled: true` |

同步载荷始终是完整的 Mnemon Pack：Pack manifest 的 `scope` 只能是 `full` 或恰好一个组件，因此无法表示持久化的组件选择，组件筛选只作为 `pull` 的一次性参数存在。仓库地址是唯一没有默认值的配置项：分支、远端目录、提交者姓名或邮箱留空时，分别回落到默认分支、默认目录，或本机 Git 已有的提交身份。`configure`、`push`、`pull` 以及每个会改动状态的 `github-` endpoint 都要求 `writeEnabled: true`，否则返回与 pack 导入相同的只读拒绝。

`config.authorName` / `authorEmail` 返回保存的选择，而不是解析后的实际提交身份。字段留空或完整的默认组合 `dsh-tingfeng sync` / `mnemon@localhost` 都使用镜像中的 Git 身份；自定义组合的非空字段优先于 Git 配置及继承的 author/committer 环境变量。Git 身份缺失的字段才回退到占位值。读取或使用此选择不会迁移保存的文件。

凭据与网络：

- token 不会出现在任何响应或错误信息中。通道在每次网络操作时解析一个凭据，顺序为：环境变量 `MNEMON_SYNC_GIT_TOKEN`、`state/sync-git.json`（权限 `0600`）中保存的 token，最后是 GitHub 登录写入 DSH 凭据存储（键 `dsh-tingfeng/github`）的凭据。
- `credentialSource` 指出生效的那一个——`environment`、`token`、`github` 或 `none`——前三者都让 `hasToken` 为 `true`，因此已登录的账号完全不需要填 token。失败会以 `details.reason` 带上类别，页面据此用自己的语言说明；有可用凭据时出现 `remote-auth`，表示主机拒绝了这个凭据。
- Git 从一个只为一条命令存在的凭据存储取得 token，用户名为仓库地址中写明的用户名；没有写明时，`gitee.com` 用 `oauth2`，其他主机用 `x-access-token`。Git 2.26 及以后的版本在命令行上得到这个用户名，它优先于这台电脑配置的任何 `credential.username`，同时关闭 `credential.useHttpPath`，交给 Git 的地址不带用户名。更早的 Git 得到的命令与以前相同，除非在该命令自身的环境中运行 `git config --get-urlmatch credential <地址>` 发现为这个地址配置了与凭据存储不同的用户名（此时地址带上凭据存储中的用户名），或开启了 `credential.useHttpPath`（此时命令将其关闭）。
- GitHub 请求先走环境自带的 `fetch`（与版本检查相同的接缝），启动器配置的代理策略对它同样生效。当这次请求完全连不上时，通道会用从 `HTTPS_PROXY`、`http_proxy`、`all_proxy` 发现的代理——Windows 上还会读系统代理设置——以 Node 自带模块搭建的 CONNECT 隧道重试一次；应答成功的代理会被记住，失效的代理会被丢弃，因此换网络后无需重启即可恢复。
- 失败只报告 GitHub 的错误码与 HTTP 状态，不回显响应体的其他内容；无法使用的设备码回应还会给出它的 content type 与字段名，但不含字段值。`accept: application/json` 请求头没有到达 GitHub 时（例如被其他插件对 `fetch` 的改写丢掉），GitHub 会以表单编码回应，通道按同样的方式读取。完全没到达 GitHub 的请求会报告传输层原因，且在没找到代理时直接指出应设置 `HTTPS_PROXY`。

如何连接仓库、每次同步做什么、同步失败时会怎样，见 [Git 仓库同步](../guides/operations.md#git-仓库同步)。

### 审查通道

| Endpoint | 行为 |
|---|---|
| `view` | 审查账本：文件路径、全部建议与待审查数量；只读 |
| `opinion` | 为某条建议追加一条意见；除非调用方指定 `agent`，作者记为 `user` |
| `decide` | 接受或拒绝一条待审查建议 |
| `reopen` | 把已决定的建议退回 `pending`，并清掉已执行位置的记录，让整份方案重新成为一次待审查的决定 |
| `reconcile` | 对合并后的本机记忆执行一次整理，把计划暂存为新的待审查条目。可选 `guidance` 字符串说明计划要达成什么，证据中还会带上同步分支持有、本机没有的条目，以及待审查建议上已记录的意见；需要 `writeEnabled` |
| `apply` | 执行已接受建议的操作，遇到第一个失败即停止。可选 `operations` 数组给出计划中的位置，只执行这些操作，因此审查者可以只采纳计划的一部分。已经执行过的位置会被跳过，没有剩余可执行操作的建议会被拒绝而不是重放；需要 `writeEnabled` |

整理本身从不写记忆：模型返回计划，计划被记录为一条建议，只有对已接受的建议执行 `apply` 才会触碰 Source。每条建议用 `appliedOperations` 记录已经执行过的位置，因此只执行一部分可以重复进行，剩下的位置也正是调用方还能看到的部分。`view`、`opinion`、`decide` 与 `reopen` 在只读 Host 上同样可用，因为它们只编辑 `state/` 下的账本。账本不是 Pack 组件，因此任何建议都不会同步到其他机器。

### 设置通道

`/dsh-tingfeng-settings` 为两个命名空间提供 `get` 与 `mutate`：`mnemon` 管理 Host 与存储设置，`mnemon-ui` 管理 `turnBar` 与 `saveAction`，保存为 `conversationInteraction`。

### 记忆组合通道

| 通道 | Endpoint | 行为 |
|---|---|---|
| `/dsh-tingfeng-view` | `dashboard` | 已安装组件、当前主策略、当前会话的 View 与回合活动，以及此处能否安装组件 |
| `/dsh-tingfeng-view` | `preview` | 按当前修订校验拟保存的组合，不写入 |
| `/dsh-tingfeng-view` | `inspect-plugin` | 读取组件包的 registry manifest：版本、`dsh-tingfeng` peer 范围，以及当前 Profile 是否已安装 |
| `/dsh-tingfeng-view-settings` | `apply` | 保存经确认的组合：主策略、组件开关与选项 |
| `/dsh-tingfeng-view-settings` | `install-plugin` | 用 DSH CLI 把经确认的包版本安装到当前 Profile |

`apply` 把主策略与各组件选项保存在 `mnemon-view` 设置范围（保存为 `memoryView`）；组件开关由 DSH 插件管理器写入 profile patch。见[配置参考](./configuration.md)。

## npm 导出与扩展服务

Core 发布 `ctx.mnemonMemory: MnemonMemoryService`，实际服务只提供 `installContributions`。Source/Strategy 作者通过 `inject = ['mnemonMemory']` 与 `installMemory` 注册，不获得引擎、控制器或注册表。各包的公开子入口以其 `package.json#exports` 为准；Source 可提供自己的 `./contracts` 和可选 `./client`。

| 入口 | 职责 |
|---|---|
| `dsh-tingfeng` | DSH Host 与默认 Starter |
| `dsh-tingfeng/core` | 不带 Host/UI 的、Source 无关的 `ctx.mnemonMemory` 服务 |
| `dsh-tingfeng/contracts` | JSON 安全的 manifest、facts、ViewSpec、View、Evidence、Receipt |
| `dsh-tingfeng/extension-sdk` | Source/Strategy 定义、生命周期注册与校验 |
| `dsh-tingfeng/testing` | 真实 Cordis 组合测试夹具与已构建 Client 制品加载器 |
| `dsh-tingfeng/client` | DSH 工作台与 Source 页面 SDK |
| `dsh-tingfeng-source-memory-spaces/provider-sdk` | Memory Spaces 自己的 Provider 子模块协议 |
| `dsh-tingfeng-source-memory-spaces/testing` | Provider 驱动测试夹具 |

通用模型工具与具名模型工具只执行当前 View 内的 route/offer；原有具名工具保留默认工作流。具名工具作用于其 Source 类型的 Starter 实例（Entry `mnemon-source-<type>`，嵌套在 include 下时也是），或该类型唯一的 Source。多个运行时 Source 都提供 `mutate` 时，`mnemon_runtime_memory` 写入 Starter 的运行时 Source；否则写入 View 唯一允许它写的那个。其他实例的 offer 由 View 列出，供 具名模型工具 使用。浏览器管理使用 `source-management-catalog`、`source-management-read`、`source-management-mutate` 与可选 `source-assistance`，Host/Source 检查实例、确认、修订与当前权限。内部 RPC 名称不是插件 SDK，页面应使用限定实例的管理客户端。见[插件开发](../development/extensions.md)。

## 国际化范围

主要 Sidebar 工作台、插件页中的配置与对话内入口支持中文和英文，并跟随 DSH locale 实时切换。品牌名、工具名和配置键不翻译。`/mnemon` 命令、模型工具卡、部分 Host 错误与兼容元数据尚未完全国际化。
