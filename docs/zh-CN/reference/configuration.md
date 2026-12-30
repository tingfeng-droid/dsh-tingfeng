# 配置参考

**简体中文** | [English](../../en/reference/configuration.md) | [文档中心](../README.md)

## 配置位置与生效方式

配置即 DSH profile 中的 `mnemon` 条目。DSH 的 settings 服务把用户值写入 profile patch：

```text
$DSH_HOME/profiles/<profile>/cordis.patch.yml
```

Web profile 的 patch 通常是 `~/.dsh/profiles/web/cordis.patch.yml`。旧宿主留下的 `settings.yaml` 会被导入 profile 一次，并保留为 `settings.yaml.imported`，参见[来自旧宿主的设置](./compatibility.md#来自旧宿主的设置)。当前全部配置标记为 `live` 生效；改动生效时会先初始化候选运行图，再原子切换 Host 服务。

执行中的回合保留已固定的运行图。已经派发的子 Agent 保留委托运行图直到本次 activation 销毁，即使父回合已结束；后续父回合和新委托的 activation 使用新 generation。保存设置不会静默扩大既有任务的 Recall 权限。

与 DSH 对所有自带配置的插件一样，Web 界面在“插件”中该插件自己的页面编辑 Mnemon 的设置，而不在“设置”中。[界面指南](../guides/ui-guide.md#在插件页中)展示了每个部分。

| 界面位置 | 设置 | 保存为 |
|---|---|---|
| 记忆组合 | 主策略；每个记忆来源各一个开关；各组件声明的选项 | `memoryView.strategyTypeId` 与 `memoryView.entries.<entry>.config`；组件的开关状态由 DSH 插件管理器写为对应 Entry 的 `disabled` 行 |
| 存储 | 数据目录、备份与迁移 | `dataDir` |
| 界面 | 记忆系统入口、回合记忆栏、存入记忆按钮 | `displayMode`、`conversationInteraction.turnBar`、`conversationInteraction.saveAction` |
| 运行时记忆页面 | 用户画像范围 | `runtimeUserScope` |
| 记忆空间页面 | 记忆 Provider；Mnemon Native 嵌入（自动、Ollama 或 OpenAI 兼容） | `state/memory-providers.json` 中的 Provider 注册表；`embedding` |
| 分层策略页面 | 任务 Agent 模型 | `taskAgentModel` |

开关与选择器立即生效；存储目录、嵌入连接与组件选项等需要输入的值要点击**应用**。Provider 可复用的服务字段（服务地址、凭据、可执行文件）保存在 Provider 注册表中，而不是 Mnemon 的 YAML；启用或保存 Provider 时，会把它已有的命名空间发现到**记忆空间 → 概览**，关闭时只移除这些本地映射。其他高级项需要直接修改 YAML。

OpenViking user key 没有 admin 权限时，可组合服务字段 `discoveryUser`、`endpoint`、`apiKey`、`account`，显式发现单个用户的记忆空间；`discoveryUser` 留空仍枚举 admin。服务字段保存在 Memory Spaces 的 Provider 注册表，不是新的 Mnemon 顶层 YAML 设置。参见 [OpenViking 配置与兼容性](../guides/memory-providers.md#运维边界)。

## 完整示例

```yaml
mnemon:
  runtimeUserScope: storage # storage | global
  # dataDir: ~/mnemon-data       # 全局存储根目录
  # cliPath: /opt/homebrew/bin/mnemon
  # store: legacy-store          # 兼容发现提示，不是常规路由目标
  timeoutMs: 10000
  defaultRecallLimit: 10
  runtimeMemory:
    memoryLimitBytes: 10240
    userLimitBytes: 4096
    maintenanceMaxTokens: 8192
  embedding:
    enabled: false
    endpoint: http://localhost:11434
    model: ''
    timeoutMs: 3000
    circuitCooldownMs: 60000
  memoryTopology:
    layers:
      runtime: { enabled: true }
      documents: { enabled: true }
      memory-spaces: { enabled: true }
  recallQuality:
    policy: strict-v1
    lowScoreThreshold: 0.25
    highScoreThreshold: 0.6
    candidateMultiplier: 3
    maxMediumResults: 4
    maxRankedResults: 4
    maxUnknownResults: 2
  retrieval:
    maxConcurrentReads: 4
    briefExcerptChars: 240
    yuanjiHintMinScore: 0.3
    localFusion:
      enabled: true
      dbPath: ''
      syncIntervalMs: 15000
      topK: 4
      rrfK: 60
      weights: { lexical: 1, exact: 0.8, relation: 0.6, time: 0.4 }
      linkDiscount: 0.7
      mmrThreshold: 0.85
      importanceWeight: 0.05
  routingGuidance: true
  lifecycleEnabled: true
  recallMode: guided
  writebackMode: guided
  tabEnabled: true
  writeEnabled: true
  taskAgentModel:
    mode: inherit # inherit | fixed
    # followConversation: true # 与 inherit 一起使用：跟随会话
    # provider: deepseek # fixed 时必填
    # model: deepseek-chat # fixed 时必填
  remoteAccess: read-only # 远程管理：read-only | trusted-host
```

## 选项

| 配置 | 默认值 | 范围 | 实现语义 |
|---|---:|---|---|
| `storageScope` | `global` | 仍兼容旧值 | 仅保留兼容解析；3.0 固定使用单一全局存储根，运行期忽略此键 |
| `runtimeUserScope` | `storage` | `storage` / `global` | 让 USER.md 与 MEMORY.md 同留在配置的数据目录，或让 USER.md 使用默认全局根，同时 MEMORY.md 与其他层仍留在数据目录 |
| `dataDir` | 未设置 | 绝对路径、`~` 或 `~/...` | 可选的单一全局存储根；未设置时按 `MNEMON_DATA_DIR`、`~/.mnemon` 解析 |
| `cliPath` | 自动发现 | 可执行路径 | 显式指定 Mnemon CLI |
| `store` | 未设置 | `[A-Za-z0-9][A-Za-z0-9_-]*` | 用于旧 Store 的兼容发现/首选提示；语义操作由 Memory Space 路由 |
| `timeoutMs` | `10000` | 100–120000 ms | 单次 CLI 硬超时 |
| `defaultRecallLimit` | `10` | 1–50 | 服务和 UI 默认召回条数；不同入口可能再收紧 |
| `runtimeMemory.memoryLimitBytes` | `10240` | 1–1048576 字节 | 完整 `MEMORY.md` 投影的 UTF-8 字节上限 |
| `runtimeMemory.userLimitBytes` | `4096` | 1–1048576 字节 | 完整 `USER.md` 投影的 UTF-8 字节上限 |
| `runtimeMemory.maintenanceMaxTokens` | `8192` | 1–1000000 tokens | Runtime 迁移与压缩 worker 的完成 token 预算；不改变元信息维护预算 |
| `embedding` | `{ enabled: false, endpoint: http://localhost:11434, model: '', apiKey: '', protocol: auto, timeoutMs: 3000, circuitCooldownMs: 60000 }` | enabled + HTTP(S) endpoint + model + 可选 apiKey + protocol（auto/ollama/openai）+ timeoutMs/circuitCooldownMs | 开启且 model 非空时，Host 向 Mnemon CLI 子进程注入 endpoint/模型/密钥/协议，并可经同一端点对 本地融合检索候选重排；model 为空视为未配置并 fail-open 回本地融合顺序。超时、HTTP 失败或维度不一致会打开冷却熔断并原样返回本地融合结果；apiKey 不出现在诊断信息中，外发文本会脱敏。关闭（默认）时剥离继承的 `MNEMON_EMBED_*` 并注入快速失败端点，不发起云端 HTTP 请求也不创建向量 sidecar 文件。`granite-embedding:278m`、`nomic-embed-text` 仅作用户示例，不是硬编码默认值 |
| `memoryTopology.layers.<id>.enabled` | 三个默认层为 `true` | boolean | 旧版记忆层标记。记忆组合中 Source 的开关会打开或关闭它的 DSH Entry，并同时恢复这个标记；读不到组件时才使用它。关闭 Source 不会删除或迁移数据 |
| `memoryTopology.layers.<id>.participation` | 每层各自的默认值 | `recall`、`write`、`projection`、`maintenance` 分别取 `off` / `manual` / `automatic` | 分层策略下每一层如何参与各类工作 |
| `memoryView.strategyTypeId` | 未设置 | Strategy type id，例如 `default-three-tier` | 当前选择的主策略，由**主策略**选择器写入，优先于 `memoryTopology.strategyId` |
| `memoryView.entries.<entry>.config` | `{}` | 组件声明的选项 | 在组件页保存的选项。开关状态不在这里：DSH 插件管理器把它写为 profile patch 中对应 Entry 的 `disabled` 行，早先保存的选择会一次性迁移过去 |
| `persistenceStrategy` | `{ mode: manual }` | `manual` / `automatic`、`providerId`、`prompt`、`rules` | 新空间的 Provider：任务 Agent 新建记忆空间时固定使用一个 Provider，或按允许的 Provider、数据边界、必需能力与偏好智能选择；已有空间仍按名称与说明路由 |
| `recallQuality.policy` | `strict-v1` | 已注册策略 ID | 在召回正文序列化给 Agent 或客户端前执行的确定性策略 |
| `recallQuality.lowScoreThreshold` | `0.25` | 0–1，低于高分阈值 | `strict-v1` 会移除低于此边界的标准化分数结果 |
| `recallQuality.highScoreThreshold` | `0.6` | 0–1，高于低分阈值 | 保留结果达到此边界时标记为高相关度 |
| `recallQuality.candidateMultiplier` | `3` | 1–5 | 在过滤前扩大各 Provider 候选请求，最多不超过服务的 50 条上限 |
| `recallQuality.maxMediumResults` | `4` | 0–50 | `strict-v1` 在全部高相关度结果之后最多接纳的中相关度条数 |
| `recallQuality.maxRankedResults` | `4` | 0–50 | `strict-v1` 最多接纳的 Provider 排名结果数；不表示标准化置信度，与中相关度结果按排名交错选择 |
| `recallQuality.maxUnknownResults` | `2` | 0–50 | `strict-v1` 在有分数证据之后最多接纳的无 score 或未声明量纲条数 |
| `retrieval.maxConcurrentReads` | `4` | 1–32 | 同时执行的 `--readonly` Mnemon CLI 只读调用上限；写命令与迁移仍走全局存储锁串行 |
| `retrieval.briefExcerptChars` | `240` | 40–2000 | 候选初筛时通过 `--brief` 请求的摘要长度；最终入选条目返回前会补齐完整正文 |
| `retrieval.yuanjiHintMinScore` | `0.3` | 0–1 | 召回为空或最高置信度低于此下限时，在结果 hint 中追加一行使用 `yuanji_search` 检索历史会话原文的中文建议 |
| `retrieval.localFusion.enabled` | `true` | boolean | 关闭或未取到向量时启用纯本地三路（词法/精确/关系/时间）融合索引；故障时回退 CLI 检索并在 source hint 标注原因 |
| `retrieval.localFusion.dbPath` | `''` | 绝对路径、`~` 或空 | 旁路 SQLite 索引路径；留空则在解析后的 `dataDir` 下推导 `tingfeng-lexical-index.sqlite`。Mnemon 主库仅以只读方式打开 |
| `retrieval.localFusion.syncIntervalMs` | `15000` | 非负毫秒 | 检查源库指纹并增量刷新旁路索引的最小间隔 |
| `retrieval.localFusion.topK`、`rrfK`、`weights` | `4`、`60`、`{ lexical: 1, exact: 0.8, relation: 0.6, time: 0.4 }` | 各范围由配置 schema 校验 | 本地融合的每路候选深度、RRF 平滑常数与各路权重 |
| `retrieval.localFusion.linkDiscount`、`mmrThreshold`、`importanceWeight` | `0.7`、`0.85`、`0.05` | 0–1 | 一跳关系扩散折扣、近重复相似度阈值与存储 importance 加成 |
| `routingGuidance` | `true` | boolean | 是否注册额外的分层路由 system section |
| `lifecycleEnabled` | `true` | boolean | 是否启用 pre-step cue |
| `recallMode` | `guided` | `guided` / `off` | 是否在每个会话注入一次可持续复用的按需 recall cue；不移除显式召回 |
| `writebackMode` | `guided` | `guided` / `off` | 是否在每个会话注入一次可持续复用的运行时记忆 cue；不移除显式写入 |
| `idleReviewMs`、`idleReview.*` | 已移除 | — | 3.0 已整体移除后台空闲审查引擎；老 Profile 中的这些键仍被兼容解析但不产生任何定时器、模型调用或行为 |
| `displayMode` | `sidebar` | `sidebar` / `builtin`；兼容旧值 `buildin` | 记忆系统入口：独立 Sidebar 或会话内标签页，共用同一工作台；旧拼写自动迁移为 `builtin` |
| `tabEnabled` | `true` | boolean | 是否挂载所选入口和工作台；关闭后 Host RPC、命令和 Agent 工具保持注册 |
| `writeEnabled` | `true` | boolean | 是否暴露语义写工具、写 RPC 和写命令 |
| `taskAgentModel` | `{ mode: inherit }` | `inherit` / `fixed`；`followConversation`：boolean | 独立任务 Agent 的模型路由：`inherit`（**跟随全局**）、`inherit` 加 `followConversation: true`（**跟随会话**），或必须同时保存 `provider` 与 `model` 的 `fixed`（**自定义**）。见[后台任务 Agent 的模型路由](#后台任务-agent-的模型路由) |
| `remoteAccess` | `read-only` | `read-only` / `trusted-host` | 非 loopback Mnemon 管理授权，仅启动时读取，由 API Gateway 映射执行 |
| `conversationInteraction.turnBar` | `true` | boolean | 回复下方的回合记忆栏，立即生效 |
| `conversationInteraction.saveAction` | `true` | boolean | 已完成回复上的**存入记忆**操作及其确认框，立即生效 |

所有值都保存在 `mnemon` 条目下并实时生效：界面的 `mnemon-ui` 设置保存为 `conversationInteraction`，记忆组合保存为 `memoryView`。存储根只会在新运行图初始化成功后原子切换。


### Runtime Memory 容量与维护预算

在**插件 → 可组合记忆 → 运行时记忆 → 容量上限**中，以字节填写用户画像和工作记忆的上限，再点击**应用**。两项均接受 1–1048576 之间的整数；**放弃修改**恢复已保存的值。默认仍为 4096 字节（4 KiB）和 10240 字节（10 KiB）。此表单保留单独配置的维护 token 预算。

长会话可以提高运行时记忆的两个字节上限和有界迁移/压缩 worker 预算，无需再补丁修改生成的包文件：

```yaml
mnemon:
  runtimeMemory:
    memoryLimitBytes: 20480
    userLimitBytes: 10240
    maintenanceMaxTokens: 32768
```

默认值保持已发布版本的 10240 / 4096 / 8192 行为。保存后会构建新的运行图，后续 Runtime 读取、写入、容量维护与 Mnemon Pack 校验统一使用这组上限。已有条目与 `memories.json` 格式不变。若把字节上限降低到当前用量以下，不会删除数据；Runtime 视图会显示超容状态，后续写入需要先压缩或重新提高上限。回滚只需删除该配置块或恢复默认值。

存储字节上限计算条目正文和分隔符。模型快照中的重要性与时间跨度注释不占用存储容量，但会占用 Strategy 已有的投影字符预算；它们不增加排序、相关性过滤或独立配置。

自动 Runtime Action（例如运行时容量维护）只能保留或提高已有条目的重要度，不能降低；容量规划与压缩提交也遵循同一规则。替换回执会说明是否保留了原重要度。用户仍可在运行时记忆页面显式降低重要度，已有条目不会被自动重新分类。

运行时记忆页面显示每个文件的已用大小与上限。

**运行时记忆：USER.md 与 MEMORY.md 及其默认上限**

### Mnemon Native 嵌入

从 Finder 或 Dock 启动的 macOS 应用通常不会继承交互式 shell 启动文件。在 Mnemon Native 中开启“由 DSH 管理嵌入配置”，即可让保存值成为每个 Mnemon 子进程的权威配置：

```yaml
mnemon:
  embedding:
    enabled: true
    endpoint: http://127.0.0.1:11434
    model: qwen3-embedding:0.6b
```

OpenAI 兼容服务器把 endpoint 指到 `/v1` 基础 URL 即可，Mnemon 会自动从 Ollama 协议切换到 OpenAI 协议（`/v1/embeddings`）；需要认证的服务填写 `apiKey`，它将以 Bearer 头注入。不以 `/v1` 结尾的兼容端点用 `protocol: openai` 显式指定协议：

```yaml
mnemon:
  embedding:
    enabled: true
    endpoint: http://127.0.0.1:8080/api
    model: bge-m3-mlx-8bit
    apiKey: sk-...
    protocol: openai
```

Host 会复制正常进程环境，然后只在子进程中覆盖 `MNEMON_EMBED_ENDPOINT`、`MNEMON_EMBED_MODEL`、`MNEMON_EMBED_API_KEY` 与 `MNEMON_EMBED_PROTOCOL`（`protocol: auto` 时不注入协议变量，由 Mnemon 按 `/v1` 自动探测）；不会修改桌面会话、`launchctl`、shell 文件或 Mnemon 持久数据。保存后会切换到新的运行图，后续调用无需重启 DSH 即可使用新值。`enabled: false` 或省略 `embedding` 时，dsh-tingfeng 不注入覆盖值，原有继承环境与 Mnemon 内建默认值保持不变。`MNEMON_EMBED_DIMENSIONS` 仍属于可通过 Host 环境继承的高级配置。

Endpoint 必须是不含凭据、查询参数或片段的 HTTP(S) 绝对 URL。Mnemon 会把记忆与查询正文发给该服务；apiKey 与其他设置一样保存在 DSH 设置文件中，远程明文 HTTP 会暴露传输内容，请使用受信任的回环地址或 HTTPS。“测试状态”要求 Mnemon CLI 0.2.13 或更高版本，针对每个已有 Mnemon Native Store 执行实际生效的 `mnemon embed --status`，报告所选模型能否为合成探测文本生成非空向量、CLI 报告的解析协议与已有向量覆盖率，不会回填或改写记忆。旧版或无法识别的 CLI 会提示升级，不会显示检测成功；单独的 `ollama_available` 只能证明 Provider 可达。覆盖率 100% 描述的是已有向量，不代表当前模型可用，也不代表已有向量与当前模型兼容。合成探测不发送已有记忆，并遵循所配置 Provider 的正常计费和超时行为。有未保存编辑时必须先保存，避免把草稿值误报成已生效。

### 记忆来源开关

每个记忆 Source 在**记忆组合**中有一个开关。它通过 DSH 插件管理器打开或关闭该 Source 的 DSH Entry，并在 profile patch 中保存为对应 Entry 的 `disabled` 行。打开表示允许主策略在需要时使用该 Source，并不强制每一轮召回或写入；关闭会同时停止它的上下文注入、工具、后台任务与数据面 Web/RPC 操作。

只要全局还注册着至少一个具有相同 `manifest.typeId` 的活动 Source，Host 就保留对应的命名工具族。3.0 固定向模型注册 7 个具名工具（`mnemon_recall`、`mnemon_remember`、`mnemon_forget`、`mnemon_link`、`mnemon_runtime_memory`、`mnemon_document_search`、`mnemon_document_manage`），通用 View 路由工具已删除。工作区更窄的 View 或旧版分层标记仍控制执行授权，不会移除其他工作区的全局工具。

首次通过 Loader 启动时，命名工具族等待 `Loader.await()` 就绪后按原有注册顺序发布；结果工具可立即使用。后续重新启用会追加恢复的工具族，不会重新注册仍在运行的工具。DSH 独立决定模型请求中的工具 schema 顺序。

配置事务只发布最终 Source 集合，回滚也遵循这一边界，中间的卸载与重载不会改变模型 schema。已有 Agent 在下一次模型请求时收到正常的 DSH 工具目录更新。委派子 Agent 的任务允许列表只包含当前已注册的工具；没有适用的 Runtime 或 Documents 写入目标时，对应写入会跳过。

**记忆组合：每个记忆来源与增强各有一个开关**

关闭是可逆的路由状态，不是删除。它在记忆系统中的页面会保留并标记为**未运行**，不读取数据面；状态页与管理目录仍可查看。重新打开后使用原来的目录与数据。最后一个运行中的 Source 不能关闭。旧版的 `memoryTopology.layers.<id>.enabled` 标记会随 Source 一起恢复，只在读不到组件时使用。

WebUI 从实时管理目录读取 Source 实例，新增 Source 无须修改前端。Source type id 匹配配置，Strategy 选择精确的实例 key。设置更新有修订栅栏，候选组合验证成功后才会替换。Core 与 Source 边界会再次检查能力、范围与当前授权。

### 召回质量策略

`strict-v1` 的 0–1 阈值只适用于明确声明为标准化 `normalized-relevance` 相关度的 Provider。它移除非正分与低于阈值的标准化结果，优先保留高相关度结果，再按已有的融合排名交错接纳中相关度和 `ranked` 结果，分别受配额限制（默认各 4 条）；最后最多接纳 2 条无分数或未声明量纲的结果。请求的总条数上限始终有效，不用弱证据补满。`balanced-v1` 把低分结果放在主要证据之后，`exhaustive-v1` 为检查保留有限数值的结果。

Hindsight 的加权最终排名分和 OpenViking 的原始相似度使用 `provider-native` 语义。有限分数按 Provider 返回顺序进入有配额的 `ranked` 档，即使大于 1 也不再降为 unknown，且不会生成 `normalizedScore`。此档只提供有序候选，不保证置信度。全局相关度阈值不能校准这些量纲；可调整 `maxRankedResults` 控制接纳量，设为 0 会关闭此档。跨 Provider 只融合排名，不比较原始分数大小；不通过钳制或每次查询的 min/max 转换把无关候选变成高相关度。

声明标准化分数却返回大于 1 的 Provider 同样进入 `ranked`，原因记为 `out-of-range-score`，并通过 `source.quality.outOfRange` 诊断。`source.quality.ranked` 统计排名候选，`unscaled` 单独统计未声明量纲，`unscored` 统计缺失分数；非有限分数会被拒绝。Source 与相关 Provider 应一起升级：旧 Source 会安全地把新的 native 声明当作未知量纲，但仍沿用旧接纳上限。不修改已存记忆或凭据。

这些是 Memory Spaces Source 自己维护的纯函数召回质量策略，配置只能选择已随该 Source 提供的策略 ID。内部注册函数不是公开插件 API；自定义检索实现应通过 Source/Provider 的公开契约接入。非法候选上限、决策或选择会回退到 `strict-v1`；配置未知 ID 会拒绝候选运行图。过滤计数通过结构化的 `source.quality` 返回，不会拼接进 Agent hint。

### 浏览器认证

DSH 负责浏览器认证或配对，以及 Host/Origin 校验。远程页面使用命名空间 API Gateway，本地回环客户端与 DSH 桌面版窗口（`dsh-app://app/`）使用各自的通道；只有 DSH 为页面声明了不持有 Host 的传输方式时，应用页面才按远程页面处理。Mnemon 网关映射单独执行 `remoteAccess`：`read-only` 允许普通读取、小范围激活和设置查看，但拒绝写入、ZIP 操作、View 变更与设置修改；没有 `trusted-host` 授权时，设置快照报告 `writable: false`。修改这项仅在启动时读取的策略后请重启 DSH。DSH `trustedHosts` 不能代替 HTTPS 或部署层访问控制。`writeEnabled=false` 是产品级只读模式，不能代替传输层认证。

完整的代理、启动 token、可信 authority、重启与验证流程见[云端 WebUI](../guides/operations.md#cloud-hosted-webui)。

## 存储根目录

<a id="storage-scopes"></a><a id="存储范围"></a><a id="workspace"></a><a id="workspaces"></a><a id="选择跨-agent-共享范围"></a>


3.0 对运行时记忆、项目档案与冷库记忆统一使用**单一全局记忆根目录**，运行期不再按工作区拆分独立子库，也不再使用 custom 子包根。

- 根目录解析优先级：`dataDir` -> `MNEMON_DATA_DIR` -> `os.homedir()` 下的 `.mnemon`。
- 老配置里的 `storageScope`（`workspace` / `workspaces` / `custom`）与 `customPacks` 键仍可被 Schema 接受（保证老 Profile 不报错），但已废弃并在运行时忽略（启动时打一次弃用日志）。插件绝不写入 `<root>/workspaces/<hash>/` 子库，也绝不删除磁盘上原有的 `workspaces/` 目录。
- `excludedWorkspaces` 与存储拆分无关：它只控制哪些工作区的会话参与记忆召回/写入行为，仍然生效。

### `global`（固定模式）

所有会话共享同一个全局根目录。设置页「常用」区的 ZIP 导出/导入备份针对该全局库（不导出工作区子库）。如需更换位置，为 `dataDir` 填写绝对路径（或 `~/...`）。

### `custom`（仅指自定义 `dataDir`）

想把这一个全局库存放到别处，直接设置 `dataDir`（或用设置页的全局存储位置卡片）：

```yaml
mnemon:
  dataDir: /absolute/path/to/mnemon-data
```

允许 `~` 与 `~/...`，拒绝相对路径。修改 `dataDir` 只切换读写目录，不会自动搬运或删除旧目录数据；如需迁移请自行备份或复制文件。


## CLI 发现优先级

```text
config.cliPath
  -> executable MNEMON_CLI_PATH
  -> each PATH directory
  -> Windows: GOBIN/mnemon.exe
              first GOPATH/bin/mnemon.exe, or ~/go/bin/mnemon.exe
              %LOCALAPPDATA%/Programs/mnemon/mnemon.exe
              %ProgramFiles%/mnemon/mnemon.exe
  -> Unix: ~/.local/bin/mnemon
           /opt/homebrew/bin/mnemon
           /usr/local/bin/mnemon
           /usr/bin/mnemon
```

显式 `cliPath` 会被采用；既可以填写完整路径，也可以填写 PATH 中的命令名（例如 `mnemon`）。状态检查与实际调用使用同一套发现规则，并在重新检查时识别安装或移除的 CLI，无需重启 DSH。若显式指定的命令不可执行，实际调用会返回启动错误，不会悄悄改用其他 CLI。Windows 自动发现接受普通 `.exe` 文件及经过验证的官方 npm `mnemon.cmd` 启动器。npm 启动器通过 Node 调用，全程不使用 shell；任意其他 `.cmd` 与 `.bat` wrapper 仍被排除。迁移至 npm 后，请将显式 CLI 配置指向 npm 启动器，并在“状态 → 检查版本”核对可执行文件路径。

## 兼容 Store 提示优先级

```text
config.store
  -> MNEMON_STORE
  -> <storageRoot>/active
  -> default
```

Memory Space 目录建立后，长期语义操作使用明确的记忆空间 ID，不依赖全局 active Store 进行路由。

## 后台任务 Agent 的模型路由

整理名称与说明、Agent 查询、新空间的 Provider 智能选择，以及手动触发的记忆调和整理与空间简介维护会创建一个不继承主对话历史的独立顶层任务 Agent；「存入记忆」、记忆空间写入与档案归档已改为机械直写或机械动作，不创建任务 Agent。它使用当前查看工作区作为 cwd；即使没有选中主 Agent session，也能落到左上角选定工作区。任务完成后释放的是 Agent 实例，DSH 已保存的本地会话记录会保留；Mnemon 不自动删除这些记录。DSH 保存它的会话时带着 DSH 给自身子代理的来源标记，侧栏和 ACP 会话列表都不会把它当作对话列出（[#435](https://github.com/omdsh-dev/dsh-tingfeng/issues/435)）。

“分层策略”页面的“后台任务 → 任务 Agent 模型”为这些任务 Agent 与后台维护 worker 提供三个选项：

- **跟随全局**（`mode: inherit`，默认）：任务 Agent 使用 DSH“创建新会话”时的默认 Provider / Model，DSH 会把它设为最近一次在任意会话中选择的模型；该路由不可用时才沿用当前可用主 Agent 的完整模型路由。会话委派的其他 worker 使用所属会话的路由。
- **跟随会话**（`mode: inherit` 加 `followConversation: true`）：使用 DSH 给发起该工作的会话自身委派所用的路由，即其最近一次请求的 provider、模型与推理等级，第一次请求之前则用创建时的路由。该会话未打开时跟随全局。`followConversation` 是独立的配置键，不认识它的版本会按**跟随全局**读取。
- **自定义**（`mode: fixed`）：保存完整的 Provider + Model（两者都必填），只覆盖 Mnemon 后台任务，不改变对话主 Agent。它还会钉住证据问答、Provider 选择、迁移、压缩、元信息维护与手动记忆调和整理 worker 的路由。

独立任务 Agent 内部如需语义判断（例如为新空间智能选择 Provider），仍可调度受限 worker；该 worker 继承任务 Agent 的模型路由。对话中的 Recall 与 Related 是 Host 直接读取，不使用任何模型路由。

```yaml
mnemon:
  taskAgentModel:
    mode: fixed
    provider: deepseek
    model: deepseek-chat
```

DSH 的实时模型目录会报告各模型的输入模态，选择器为支持图片的模型标记**图片输入**。选中它不代表 Mnemon 后台任务会摄取图片：整理名称与说明、Agent 查询、智能选择与手动记忆调和整理仍只提交文本与有界证据。在主对话中，dsh-tingfeng 追加生命周期指引时会保留 DSH 管理的图片块及其附件引用，活动阈值只计算文本块。原始图片字节不会复制进运行时记忆、项目档案或记忆空间。

当前策略不驱动运行时容量维护时，**记忆系统**会直接列出未运行的维护任务，无需先选择会话。3.0 只随附带运行时容量维护的分层策略。设置页会说明生效条件；手动操作继续遵循原有权限。

## 冷库短编号

冷库条目在 Mnemon 里用 36 位 UUID 寻址，而每次改写都会换一个新的 UUID——CLI 没有 update，改写就是新行加软删除旧行。把 UUID 当作日常检索入口并不成立：它既背不下来，也会在条目被整理后失效。

**短编号**给每条一个 `Z001` 这样的把手。**它是当前行的指针，不是稳定身份**：新建 `default` 条目时分配新号；用插件删除条目或索引重建时，指向已不存在条目的映射会被清理。发号计数器 `next` 只增不减，**空出来的号码不会自动发给新条目**；若希望改写前后沿用同一编号，可在写新删旧之间把原编号改指新 UUID。

| 键 | 默认值 | 范围 | 含义 |
|---|---:|---|---|
| `shortIds.enabled` | `false` | boolean | 是否维护短编号表并在检索入口识别编号 |
| `shortIds.prefix` | `Z` | 非空字符串 | 编号前缀 |
| `shortIds.digits` | `3` | 1–9 | 编号数字位数，不足补零 |

编号表保存在存储根目录的 `short-ids.json`，与 `runtime/`、`documents/`、`skills/` 同层，**不包含在 ZIP 备份包内**：两台机器对同一条目持有不同编号是允许的。宿主升级替换的是包目录，不触及这个文件。

### 编号如何被识别

`mnemon_recall` 在走常规检索之前先判断入参是否为编号（前缀加固定位数数字，**大小写不敏感**）。命中则两步查找：编号表换成 UUID，再用 `mnemon show` 取那一条。结果里 `mode` 为 `handle`、`score` 为 `1`，与精确命中一致。

**查不到时退回常规检索，不报错也不返回空**：一串长得像编号的文字仍可能真的是要搜的内容。不存在的前缀（如不存在的号）走的就是这条路。

**编号只在插件工具里有效。** `mnemon` 是第三方 CLI，不认识编号，因此直接跑命令行检索编号仍是普通词法匹配，拿回一堆不相干的结果。**批量与脚本化场景请继续用锚词**，不要依赖编号。

```yaml
mnemon:
  shortIds:
    enabled: true
    prefix: Z
    digits: 3
```

## 冷库索引生成

手工维护的索引会腐烂，腐烂的方式是静默的：条目改名、分组多一行，而表格还在描述上一版。这份工作可以分两半——**判断一条讲什么**需要人（或模型），**让表格与库保持同步**是记账，后者应当自动。

开启后，插件在库发生变动时重写索引文件中两个标记之间的部分，标记之外的手写章节（怎么搜、易错点）原样保留。

| 键 | 默认值 | 范围 | 含义 |
|---|---:|---|---|
| `indexSync.enabled` | `false` | boolean | 是否自动生成索引块 |
| `indexSync.targetPath` | 空 | 路径 | 索引文件；空表示不生成 |
| `indexSync.debounceMs` | `60000` | 0–3600000 ms | 最后一次改动之后的静默期，到期写一次 |
| `indexSync.summary.provider` | `none` | `none` / `ollama` | 摘要来源：本地模型，或**不调用模型** |
| `indexSync.summary.endpoint` | `http://127.0.0.1:11434` | HTTP(S) 地址 | `ollama` 时的端点 |
| `indexSync.summary.model` | `qwen3.5:4b` | 模型名 | `ollama` 时的模型 |
| `indexSync.summary.maxChars` | `60` | 10–200 | 单条摘要字符上限 |
| `indexSync.summary.maxInputChars` | `800` | — | 送去摘要的正文前缀长度 |

静默期不是固定间隔而是**推迟写入**：一轮整理合并六条会写六次，若每次都落盘就是同一个文件重写六遍、中间状态被人读到五遍。等库安静下来再写一次。需要立刻读取索引的调用方通过 `flush()` 立即写并取消计时器。注意：触发防抖的入口是插件写入/删除 `default` 空间（含 `mnemon_remember`/`mnemon_forget`、`/mnemon` 写入命令、网页「存入记忆」）与宿主启动；直接用 Mnemon CLI 写删库不会触发防抖回调。

### 三道写前自检

索引是**每轮注入**的，这决定了它的错误比一般生成文件更严重：**旧索引会被下一次成功运行修好，坏索引会一直重复给模型**，直到有人发现。因此渲染结果在写盘前检查三件事，**任何一项不通过就完全不写**，保留旧文件并报错：

- **条数守恒** —— 渲染出的数据行数等于本次读到的条目数；
- **编号不为空** —— 不得出现空编号或占位横线；
- **摘要不复述标题** —— 摘要若只是把标题换个说法，等于没有提供信息，该行退回取正文。

三种形态都在测试里真实出现过：行识别写死「反引号开头」时，没有编号的行全部消失，条数对不上；模型偶尔把标题改写一遍当作摘要返回。

### 没有本地模型时

`provider: none` 不调用任何模型，摘要按固定顺序取：正文第二行的摘要行 → 第一个二级小标题（剥掉「一、」「3.」这类序号）→ 第一句正文（跳过括号注记、表格行与代码块）→ 条目标题。

**在正文里写一行摘要，可以在没有模型的机器上得到好摘要。** 有模型时仍优先用模型：从 800 字提炼一句比手写准确。该长度是实测结果——输入 1200 字反而比 800 字更浅，模型把预算花在概括全文上而不点关键判据。

`provider` 写 `ollama` 但服务没起时，**每次生成都要等满超时**（约 20 秒）才降级；写 `none` 则立即返回。没有本地模型的机器请显式写 `none`。

```yaml
mnemon:
  indexSync:
    enabled: true
    targetPath: <索引文件路径>
    summary:
      provider: none
```

## 写入闸门

技能通过 `skill` 工具展开才进入上下文。一条写在记忆里的「写之前先读技能」实测长期未被遵守——规则读过了，不代表照着做。**闸门把「记得做」换成「不做就写不了」。**

| 键 | 默认值 | 范围 | 含义 |
|---|---:|---|---|
| `skillGate.enabled` | `false` | boolean | 是否启用 |
| `skillGate.instruction` | 空 | ≤600 字符 | 自定义拒绝提示；空用内置英文 |

行为是**读到技能即放行**：当前会话一旦调用 `skill` 工具读取过技能，之后本会话内的写入都不再拦截。只有在还没读到技能时，才按「每个模型 turn 拦第一次、同一 turn 重试放行」兜底——DSH 的 turn 是模型循环的一轮而非一个用户回合，早期按 turn 反复重新拦截会让「读一次技能」只管一轮、表现为一直不给写，因此改为会话级读到后放行。

**只拦写入，且管两类目标**：
- **4 个记忆/文档写入工具**：`mnemon_runtime_memory`、`mnemon_remember`、`mnemon_forget`、`mnemon_document_manage`。读取类工具（如 `mnemon_recall`、`mnemon_document_search`）永不拦。
- **4 个规则与记忆投影文件**：运行时记忆的两份投影（`.mnemon/runtime/MEMORY.md`、`.mnemon/runtime/USER.md`）和两份规则文件（`~/.agents/AGENTS.md`、`~/.dsh/AGENTS.md`）。其他路径的 `write`/`edit` 一律放行，临时文件不受影响。

命令行写入同样受管，判据是**目的地**而不是「命令里提到了文件名」：

> 下表中的 `<被守护文件>` 指上面列出的 4 个规则/投影文件之一。
命令行写入同样受管，判据是**目的地**而不是「命令里提到了文件名」：

| 命令 | 结果 | 原因 |
|---|---|---|
| `cp <被守护文件> /tmp/bak` | 放行 | 目标是临时目录，源不是目的地 |
| `cat <被守护文件> > /tmp/x` | 放行 | 同上 |
| `sed -n '1,20p' <被守护文件>` | 放行 | `-n` 只打印 |
| `echo x > <被守护文件>` | 拦 | 目的地是被守护文件 |
| `cp /tmp/x <被守护文件>` | 拦 | 目的地是被守护文件 |
| `sed -i 's/a/b/' <被守护文件>` | 拦 | 就地改写 |

**这是这个功能最容易被改错的地方。** 早期版本按「命令里是否出现文件名」判断，于是备份索引这种日常操作被拒；随后补齐 Windows 动词时又把路径参数一律当目标，导致读取命令被拒；最后是重定向取目的地时用了可跨行的空白模式，多行脚本里前一行的重定向会取到后一行的路径。**判据始终是「目的地是谁」**，请在改这张表之前先读 `skill-gate.ts` 里各条正则上方的理由。

**已知边界**：通过解释器表达式或辅助脚本写入都绕得过去，将来也是。解析任意程序的写入目的地做不到，而每放宽一次就多一次对读取的误拒——闸门要的是让人想起读技能，不是拦住执意写入的人。

```yaml
mnemon:
  skillGate:
    enabled: true
    instruction: ""
```

## Provider 要求

普通 worker 会优先选择 `spawn`；如果没有该名称，可以选择另一个不继承父上下文的 provider，前提是它限制深度（`depthLimit`），并让子 Agent 使用自己的指令和工具：


每个子 Agent 都通过固定注册的同一个 `mnemon_subagent_result` 工具交回结果，并带上为它签发的可撤销 `requestId`：子 Agent 返回 `{ requestId, result }`，Host 按该操作的 schema 校验 `result`，拒绝过期或其他子任务提交的结果。

记忆写入与归档整理以模型当轮显式调用或网页手动操作为主；后台不再运行空闲复盘定时器（兼容规则见上文配置表）。

## 只读配置

```yaml
mnemon:
  writeEnabled: false
```

效果：

- 不注册模型写工具；
- 写与激活 RPC 保持注册，在 Host 边界拒绝记忆 mutation；
- `/mnemon remember` 和 `/mnemon forget` 拒绝；
- Source 管理与模型 action 同样不能绕过 Host 的写入限制。

它是“功能只读”，不是文件系统只读模式：Runtime 控制器仍可能初始化或修复投影，Document 搜索会更新 LRU 访问时间，Mnemon 读命令也可能触发上游数据库迁移。不要把 `writeEnabled=false` 用作只读挂载的安全承诺。

## 开关交互

```text
writeEnabled=false
  -> overrides all explicit semantic writes

writebackMode=off
  -> no write cue, no scored review
  -> explicit writes remain when writeEnabled=true

recallMode=off
  -> no recall cue
  -> explicit recall remains

lifecycleEnabled=false
  -> no lifecycle cues or review
  -> UI, commands, and explicit tools remain

routingGuidance=false
  -> removes only mnemon:routing
  -> runtime-memory context remains
```

## 入口位置：`displayMode` 与 `tabEnabled`

记忆系统默认使用 Sidebar：从 DSH 左侧栏打开独立主内容区工作台，使用无 Mnemon Logo 的 DSH 官方风格极简皮肤。设置 `displayMode: builtin`，或在**界面 → 记忆系统入口**中选择**会话标签页**，即可把同一个工作台放进当前会话的 `conversation.view` 标签页。页面、导航、弹窗和样式全部共用，不维护另一套 builtin 界面。主题作者可在两种位置使用[受支持的表面选择器与自定义属性](../guides/ui-guide.md#theme-skin-overrides)。

侧栏“记忆系统”的样式、折叠图标和选中状态与 DSH 原生“插件”入口一致。重复点击仍保持打开；**返回会话**或 Esc 会回到当前会话。选择“插件”、其他原生面板或“新建会话”会切换主面板。与任务看板、SSH 切换时，同时同步面板可见性和入口状态，即使其他插件的激活通知遗漏，点击也能重新打开记忆系统。

会话标签页隐藏页眉中的存储模式标记、工作区选择和对齐控件。所有读取、写入和独立任务请求都通过现有 Host 路由跟随所属会话：


既有 `runtimeUserScope: global` 例外仍让 USER.md 保持全局。切换入口不会改变范围、迁移记忆数据或恢复旧 builtin 导航。选择后立即切换入口。

规范拼写统一为 **`builtin`**。历史上的 `displayMode: buildin` 偏好仍会被识别，运行时与界面统一使用 `builtin`。Host 启动及配置外部热更新时，通过 DSH 带修订号保护的设置接口自动写回这一个字段；旧客户端 RPC 提交 `buildin` 也直接保存为 `builtin`。其他字段和配置注释保持不变，并发期间用户明确选择的 Sidebar 优先，不会被迁移覆盖。

在**插件 → 可组合记忆**页面保存后，当前界面会立即更新。回环页面上，Client 还会跟随 DSH 的设置文档：在其他窗口保存，或 Host 重新加载了对 profile 的修改，都无需刷新浏览器即可看到。远程页面不接收 DSH 的设置镜像，需要刷新才能看到别处的修改。

如果旧值只来自组合 profile，迁移保存一条规范的用户设置覆盖，不直接改写 profile 文件。只读设置仍识别旧拼写，但不会绕过只读限制写盘；落盘失败会记录在 Host 日志中，不会关闭已归一化的入口。

`tabEnabled=false` 会实时移除所选入口和工作台；重新开启后恢复配置的入口位置，两种入口不会同时出现。Host RPC、命令和工具保持注册，运行中的 Agent 或命令不会因界面开关而失效。对话中的回合记忆栏与存入记忆仍由各自的界面开关控制，并跳转到所选入口。

## Profile patch 覆盖

包内 `cordis.patch.yml` 提供默认 config 行。DSH profile 的同 ID 配置可能整体覆盖这行。不要在 profile 的最终 patch 中只增加 `cliPath`；请改用 `MNEMON_CLI_PATH` 或用户设置 `mnemon.cliPath`。确因其他原因需要自定义 profile patch 时，应保留仍需启用的全部键，而不是假设深合并。

已认证网关管理所需的 `remoteAccess` 覆盖属于这种整行自定义。请使用[远程管理操作步骤](../guides/operations.md#remote-management)中的完整、可随升级核对的示例，保留当前配置的其他字段；单独的 `config: { remoteAccess: trusted-host }` 片段会替换这些字段。

## 常见配置

全局存储根目录自定义：

```yaml
mnemon:
  dataDir: /Volumes/AgentData/mnemon
```

在会话标签页中打开记忆系统：

```yaml
mnemon:
  displayMode: builtin
```

显式指定 Windows CLI 路径：

```yaml
mnemon:
  cliPath: 'C:\Users\alice\AppData\Local\Programs\mnemon\mnemon.exe'
```

自定义数据盘和较长 CLI 超时：

```yaml
mnemon:
  dataDir: /Volumes/AgentData/mnemon
  timeoutMs: 30000
```

保留显式工具、关闭生命周期行为：

```yaml
mnemon:
  lifecycleEnabled: false
```

仅关闭后台写回判断：

```yaml
mnemon:
  writebackMode: off
```
