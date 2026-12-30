# 3.0 迁移说明

本页说明从 2.x 升级到听风（`dsh-tingfeng`）`3.0.1` 的配置、工具与数据目录变化。正常安装只需在 Profile 的 `package.json` `dependencies` 与 `dsh.profile.bundles` 中引用包名 `dsh-tingfeng`（版本 `3.0.1`），**不要把包内 `cordis.patch.yml` 的 `insert` 块复制到用户 Profile 的 `cordis.patch.yml`**。

## 运行环境

- DSH `>=0.3.0`（覆盖 0.3 与 0.4 系列预发布版，按 `includePrerelease: true` 判定）；不再支持 0.2.x。
- Node.js `>=22.13.0`（该版本起免 flag 支持 `node:sqlite`）。
- Mnemon CLI 已随包内置（Mnemon Native `0.2.10`），开箱即用；仅当你想指定自己的 Mnemon CLI 构建时才需要安装并用 `cliPath` 指定路径。无需全局 `npm install -g @mnemon-dev/mnemon`。

## 包结构（共 7 个包，版本统一 3.0.0）

保留根包 `dsh-tingfeng` 与 6 个子包：`dsh-tingfeng-provider-mnemon-native`、`dsh-tingfeng-source-documents`、`dsh-tingfeng-source-memory-spaces`、`dsh-tingfeng-source-runtime`、`dsh-tingfeng-source-skills`、`dsh-tingfeng-strategy-default-three-tier`。原 `dsh-tingfeng-strategy-general`、`dsh-tingfeng-strategy-light-context`、`dsh-tingfeng-strategy-scoped` 三个策略包已移除，请从 Profile 的 `dependencies` 与 `dsh.profile.bundles` 中删除并清理 `cordis.patch.yml` 里指向已删策略 id 的孤立覆盖块（保留 `- id: mnemon` 用户定制块）。

## 模型工具（固定 7 个）与机械直写

模型只注册 7 个工具：`mnemon_recall`、`mnemon_remember`、`mnemon_forget`、`mnemon_link`、`mnemon_runtime_memory`、`mnemon_document_search`、`mnemon_document_manage`。

- `mnemon_remember`、`mnemon_forget`、`mnemon_link` 以及 `/mnemon` 的写入/删除、「一键存记忆」全部改为**机械直写**：不再派 LLM 写子代理改写正文；正文逐字节落库，不拆条、不加备注。
- 未指定空间时固定写默认空间 `default`（全新库尚无 `default` 时首次写入自动创建，非 `default` 的已命名空间不存在时报错、不自动创建）；`default` 写入分配 Z 短号并触发冷库索引防抖回调（`indexSync.debounceMs` 默认 `60000` ms 即 1 分钟，显式传值优先）；非 `default` 空间不分配 Z 短号。`mnemon_forget` 删除后释放对应短号并触发索引回调。
- 「一键存记忆」保留 `#342` 幂等重放（同一 key 同内容重发不重复落库）、`writeEnabled` 门禁、8000 字正文上限与 200 字 key 上限，全流程模型调用次数为 0。
- 网页上的手动按钮「记忆调和整理」（reconcile）与「空间简介维护」（maintainMetadata）保留，只在你点击时调用任务模型运行。
- 技能模块改为本地技能管理与本地技能包导入/导出（在 WebUI 技能管理页操作），不再有技能市场。

<a id="retired-tools"></a>
## 退役与不再向模型注册的工具名对照

| 旧工具名 | 3.0 状态 | 替代方式 |
|---|---|---|
| `mnemon_view_route` | 已删除模型工具 | 使用保留的具名只读工具 `mnemon_recall` / `mnemon_document_search` |
| `mnemon_view_action` | 已删除模型工具 | 使用具名写入工具 `mnemon_remember` / `mnemon_runtime_memory` / `mnemon_document_manage` |
| `mnemon_memory_body_create` | 不再向模型注册 | 网页「记忆空间」页按钮或终端包装命令 `store create` |
| `mnemon_memory_body_update` | 不再向模型注册 | 网页「记忆空间」页重命名/启停空间 |
| `mnemon_memory_body_merge` | 不再向模型注册 | 网页「记忆空间」页或终端包装命令 |
| `mnemon_memory_bodies` | 不再向模型注册 | 网页空间列表或 `/mnemon status` |
| `mnemon_related` | 不再向模型注册 | `mnemon_recall` 召回或终端 `related <id>` |
| `mnemon_status` | 不再向模型注册 | `/mnemon` 无参或 `/mnemon status`、网页状态页 |
| `mnemon_document_create` | 不再向模型注册（并入 `mnemon_document_manage`） | `mnemon_document_manage` 传 `action: 'create'`（含 `title`、`content`） |

## 已删除的后台空闲复盘（idleReview）

后台 `idleReview` 复盘引擎（定时器、水位线持久化、复盘委派）已整体移除。老 Profile 若仍带 `idleReview` 或 `idleReviewMs` 配置键，Schema 兼容接受、不报错，但运行时完全忽略、不会启动任何复盘定时器或模型调用。

## 单一全局记忆库（storageScope / customPacks）

存储固定为**单一全局根目录**：优先 `dataDir`，其次 `MNEMON_DATA_DIR`，默认 `os.homedir()` 下的 `.mnemon`。不再按工作区拆分成多个独立库。老配置中的 `storageScope`（如 `workspaces`）与 `customPacks` 作为已废弃可选键保留解析兼容、运行时忽略并打一次弃用日志；绝不写入旧的 `workspaces/` 子库目录，也绝不删除用户原有的 `~/.mnemon/workspaces` 文件。会话来源过滤（`excludedWorkspaces`）仍然保留。同一 `mnemon-native` Provider 下多个 Space 的列举、启停与按 Space 检索/合并能力完整保留。ZIP 全局导出/导入备份保留在常用设置区。

## 高级操作终端包装脚本（cliFallback）

高级空间管理（如合并空间、按 ID 查看完整条目 `show`）通过终端包装脚本执行：默认路径 `<dataDir>/tools/mnemon-fallback/mnemon-advanced.cmd`（Windows）或 `.sh`（POSIX），配置 `cliFallback.enabled`（默认 `true`）与 `cliFallback.commandPath`（默认空=自动路径）可自定义。包装脚本调用解析到的内置 CLI 绝对路径并自动带上 `--data-dir <数据目录>`；仅在配置启用且 CLI 文件存在时原子写入。模型提示词在 1~3 行内指引该包装命令，CLI 不可用时自动省略提示。

