# Migrating to 3.0

This page covers configuration, tool and storage changes when upgrading to dsh-tingfeng `3.0.0`. Normal installation only references package name `dsh-tingfeng` (version `3.0.0`) in the Profile's `dependencies` and `dsh.profile.bundles`. **Do not copy the `insert` block from the package's bundled `cordis.patch.yml` into your profile's `cordis.patch.yml`.**

## Runtime requirements

- DSH `>=0.3.0` (covers 0.3 and 0.4 prereleases under `includePrerelease: true`); 0.2.x is no longer supported.
- Node.js `>=22.13.0` (`node:sqlite` without flags from Node 22.13).
- Mnemon CLI is bundled with the package (`0.2.10`) and works out of the box. Only install your own Mnemon CLI and set `cliPath` if you want a specific build. A global `npm install -g @mnemon-dev/mnemon` step is not required.

## Packages (7 packages, all 3.0.0)

The root `dsh-tingfeng` package plus 6 subpackages: `dsh-tingfeng-provider-mnemon-native`, `dsh-tingfeng-source-documents`, `dsh-tingfeng-source-memory-spaces`, `dsh-tingfeng-source-runtime`, `dsh-tingfeng-source-skills`, `dsh-tingfeng-strategy-default-three-tier`. Remove the retired `dsh-tingfeng-strategy-general`, `dsh-tingfeng-strategy-light-context` and `dsh-tingfeng-strategy-scoped` packages from `dependencies` and `dsh.profile.bundles`, and remove orphaned `cordis.patch.yml` override blocks targeting retired strategy ids (keep your custom `- id: mnemon` block intact).

## Model tools (7 fixed) and mechanical direct writes

The model sees exactly 7 tools: `mnemon_recall`, `mnemon_remember`, `mnemon_forget`, `mnemon_link`, `mnemon_runtime_memory`, `mnemon_document_search` and `mnemon_document_manage`.

- `mnemon_remember`, `mnemon_forget`, `mnemon_link`, `/mnemon` writes and **Save to memory** all use **mechanical direct writes** — no LLM writer child rewrites the text. Content is stored verbatim without splitting or appended notes.
- Writes without an explicit space id target `default`. A `default` write allocates a Z handle and triggers the index debounce callback (`indexSync.debounceMs` defaults to `60000` ms = 1 minute; explicit values win). Non-default spaces never receive Z handles. `mnemon_forget` releases the handle and triggers the index hook.
- Save to memory keeps `#342` idempotent replay, `writeEnabled` gating, the 8000-character body limit and 200-character key limit, with zero model calls.
Manual web buttons for memory reconciliation (reconcile) and space description maintenance (maintainMetadata) remain and run only when you click them.
- Skills provides local skill management and local skill pack import/export in the WebUI Skills page; there is no skill marketplace.

<a id="retired-tools"></a>
## Retired and unregistered model tools

| Legacy tool name | 3.0 status | Replacement |
|---|---|---|
| `mnemon_view_route` | Model tool removed | Use retained named read tools `mnemon_recall` / `mnemon_document_search` |
| `mnemon_view_action` | Model tool removed | Use named write tools `mnemon_remember` / `mnemon_runtime_memory` / `mnemon_document_manage` |
| `mnemon_memory_body_create` | Not registered for the model | WebUI Memory Spaces page or terminal wrapper `store create` |
| `mnemon_memory_body_update` | Not registered for the model | WebUI Memory Spaces page to rename or switch a space on/off |
| `mnemon_memory_body_merge` | Not registered for the model | WebUI Memory Spaces page or terminal wrapper |
| `mnemon_memory_bodies` | Not registered for the model | WebUI space list or `/mnemon status` |
| `mnemon_related` | Not registered for the model | `mnemon_recall` or terminal `related <id>` |
| `mnemon_status` | Not registered for the model | Bare `/mnemon` or `/mnemon status`, or the WebUI Status page |
| `mnemon_document_create` | Not registered for the model (merged into `mnemon_document_manage`) | `mnemon_document_manage` with `action: 'create'` (`title`, `content`) |

## Idle review removed

The background `idleReview` review engine (timer, persisted watermark, review delegation) was removed. Legacy profiles that still contain `idleReview` or `idleReviewMs` parse without error, but those keys are ignored at runtime and start no timer or model call.

## Single global memory library (storageScope / customPacks)

Storage is a **single global root**: `dataDir` if set, else `MNEMON_DATA_DIR`, else `.mnemon` under `os.homedir()`. Legacy `storageScope` (such as `workspaces`) and `customPacks` keys are accepted for compatibility, ignored at runtime with a one-time deprecation log, and never written. Existing `~/.mnemon/workspaces` files are never touched. Session source filtering (`excludedWorkspaces`) is retained. Multiple Spaces on the single `mnemon-native` Provider still support listing, activation and scoped/merged search. Global ZIP export/import backup remains in the common settings group.

## Terminal fallback wrapper (cliFallback)

Advanced space administration (merging spaces, `show` for one full entry) runs through a wrapper script: default `<dataDir>/tools/mnemon-fallback/mnemon-advanced.cmd` on Windows or `.sh` on POSIX, configurable via `cliFallback.enabled` (default `true`) and `cliFallback.commandPath` (default empty = auto path). The script calls the resolved CLI's absolute path with `--data-dir <dataDir>`, written atomically only when enabled and the CLI exists. Model guidance mentions the wrapper in 1-3 lines and omits it when the CLI is unavailable.

