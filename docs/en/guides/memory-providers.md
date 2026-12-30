# Long-term memory Providers

[简体中文](../../zh-CN/guides/memory-providers.md) | **English** | [Documentation](../README.md)

Memory Spaces hold dsh-tingfeng's long-term memory. 3.0 bundles and enables only the local **Mnemon Native** Provider: it uses the bundled Mnemon CLI 0.2.10 and local SQLite, needs no global CLI install, and ships no other Provider package or multi-Provider federation. The Provider child-module contract itself is still public — third parties can write their own Provider module and list it in the `providers` configuration.

## Capability matrix

| Provider | Data plane | Recall / browse | Graph / related | Write | Forget |
|---|---|---|---|---|---|
| **Mnemon Native** | Bundled Mnemon CLI over local `mnemon.db` | Yes / yes | Full typed graph / yes | Mechanical direct write, content kept verbatim | Soft delete and release the short handle |

The Host exposes only capabilities the adapter can honor; the UI and Agent tools never fabricate missing graph, related, link, browse or delete semantics.

<a id="service-and-memory-space-fields"></a>

## Service and memory-space fields

Mnemon Native storage is fixed at one global root: `dataDir` first, then `MNEMON_DATA_DIR`, defaulting to `.mnemon` under `os.homedir()`. Multiple spaces under the same Provider are stored independently, activated independently, searched in isolation and merged; embedding is configured under `embedding`.

The **Memory Provider** area of the Memory Spaces page under **Plugins → dsh-tingfeng** keeps the Provider settings and switch, while **Memory Spaces → Overview** creates, edits, activates and deletes Memory Spaces.

## Storage compatibility and legacy settings

- Legacy `storageScope` and `customPacks` keys are accepted for compatibility, ignored at runtime with one deprecation log; stores are never written under old `workspaces/` subdirectories, and existing user files under ``/.mnemon/workspaces` are never deleted.
- Session source filtering (`excludedWorkspaces`) remains.
- Disconnect removes only the local catalog entry, never the underlying data; forget follows Mnemon Native capabilities and releases the matching Z short handle in `default`.
- The WebUI never calls the local CLI directly; Provider I/O stays in the Host with cancellation, timeouts, output caps and shell-disabled argument execution.

## Recall quality semantics

Mnemon Native recall keeps bounded evidence and the existing `recallQuality` policy; Z short-handle exact recall also invokes the bundled CLI directly on Windows. See [Recall quality policy](../reference/configuration.md#recall-quality-policies).

## Operational boundaries

- The Mnemon CLI is bundled (0.2.10); set `cliPath` only when you want your own build.
- Backup and ZIP backup keep the Mnemon Pack format; ZIP backup covers runtime memory, Project Documents and the single global root used by Memory Spaces.
- Mnemon Native recall records operations in a log and uses access counts for retention; direct web search and entity lookup use read-only snapshots.
- Storage lives in one local global root; multi-Space recall, switching and isolation remain fully supported.

Source attribution and license boundaries are in [THIRD_PARTY_NOTICES](../../../THIRD_PARTY_NOTICES.md).
