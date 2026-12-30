# 长期记忆 Provider

**简体中文** | [English](../../en/guides/memory-providers.md) | [文档中心](../README.md)

记忆空间保存 dsh-tingfeng 的长期记忆。3.0 只随附并支持本地 **Mnemon Native** Provider：它使用随包内置的 Mnemon CLI 0.2.10 与本地 SQLite，不需要全局安装 CLI，也不再随仓库附带其他 Provider 包或做多 Provider 联邦。第三方仍可按同一 Provider 子模块协议开发自己的 Provider 并配置到 `providers` 列表中。

## 能力矩阵

| Provider | 数据面 | 召回 / 浏览 | 图谱 / 关联 | 写入 | 遗忘 |
|---|---|---|---|---|---|
| **Mnemon Native** | 随包内置 Mnemon CLI 操作本地 `mnemon.db` | 支持 / 支持 | 完整类型图谱 / 支持 | 机械直写，正文逐字保真 | 软删除并释放短号 |

Host 只暴露适配器能够兑现的能力；UI 与 Agent 工具不会伪造缺失的图谱、关联、链接、浏览或删除语义。

<a id="服务与记忆体字段"></a>

## 服务与记忆空间字段

Mnemon Native 的存储固定为单一全局根目录：优先配置 `dataDir`，其次 `MNEMON_DATA_DIR`，默认 `os.homedir()` 下的 `.mnemon`。同一 Provider 下的多个记忆空间分别保存、分别启停、按空间隔离检索并可合并结果；嵌入配置在 `embedding` 中设置。

“记忆空间”页面（在**插件 → 可组合记忆**中点击“记忆空间”）的“记忆 Provider”保留 Provider 设置与开关，“**记忆空间 → 概览**”负责创建、编辑、启停与删除记忆空间。

## 存储兼容与旧配置

- 旧配置里的 `storageScope`、`customPacks` 仅做解析兼容，运行时忽略并记录一次弃用日志；不会写入旧的 `workspaces/` 子库目录，也不会删除用户原有的 `~/.mnemon/workspaces` 文件。
- 会话来源过滤 `excludedWorkspaces` 仍保留。
- 「断开」只删除本地目录登记，不删除底层数据；单条记忆的「遗忘」仍按 Mnemon Native 能力执行，并在 `default` 空间释放对应 Z 短号。
- WebUI 不直接调用本地 CLI；Provider I/O 都留在 Host，统一具备取消、超时、进程输出上限和禁用 shell 的参数执行。

## 召回质量语义

Mnemon Native 的上下文召回继续使用既有的有界证据与 `recallQuality` 质量策略；Z 短号精确召回在 Windows 下也能直接调用内置 CLI。配置见[召回质量策略](../reference/configuration.md#召回质量策略)。

## 运维边界

- Mnemon CLI 已随包内置（0.2.10），仅当你想指定自己的构建时才需要 `cliPath`。
- 备份使用 ZIP（内部采用 Mnemon Pack 载荷格式），覆盖运行时记忆、项目档案与记忆空间所在的单一全局根目录；跨机器搬运记忆可用导出 ZIP 后在另一台机器「安全导入」合并。
- Mnemon Native 的召回会记录操作日志并参考访问次数执行保留策略；网页直接检索与实体页查找使用只读快照。
- 存储位于本地单一全局根目录，多 Space 检索、切换与隔离能力完整保留。

来源归属与许可证边界见[第三方声明](../../../THIRD_PARTY_NOTICES.md)。
