# Configuration Reference

[简体中文](../../zh-CN/reference/configuration.md) | **English** | [Documentation](../README.md)

## Configuration Location and Activation

The configuration is the `mnemon` entry of the DSH profile. DSH's settings service writes user values into the profile patch:

```text
$DSH_HOME/profiles/<profile>/cordis.patch.yml
```

The Web profile's patch is commonly `~/.dsh/profiles/web/cordis.patch.yml`. A `settings.yaml` left by an older host is imported into the profile once and kept as `settings.yaml.imported`; see [Settings from older hosts](./compatibility.md#settings-from-older-hosts). All current settings are marked `live`; after a change is applied, the Host initializes a candidate runtime graph and then switches to it atomically.

A turn in progress keeps the runtime graph it started with. A subagent already dispatched keeps its delegated graph until its activation is disposed, even after the parent turn ends; later parent turns and newly delegated activations use the new generation. Saving settings never silently widens the Recall authority of a task already running.

As DSH does for every plugin that carries its own configuration, the Web interface edits Mnemon's settings on its page under **Plugins**, not in Settings. The [UI guide](../guides/ui-guide.md#on-the-plugins-page) shows each part.

| Where in the UI | Settings | Saved as |
|---|---|---|
| Memory composition | Main strategy; one switch per memory source; each component's declared options | `memoryView.strategyTypeId` and `memoryView.entries.<entry>.config`; each component's on/off is its Entry's `disabled` row, written by DSH's plugin manager |
| Storage | Data directory, backup and migration | `dataDir` |
| Interface | Memory System opens in, turn memory bar, save to memory | `displayMode`, `conversationInteraction.turnBar`, `conversationInteraction.saveAction` |
| Runtime memory's page | User profile scope | `runtimeUserScope` |
| Memory Spaces' page | Memory providers; Mnemon Native embedding (auto, Ollama or OpenAI-compatible) | The Provider registry in `state/memory-providers.json`; `embedding` |
| Layered strategy's page | Task Agent model | `taskAgentModel` |

Switches and selectors apply at once; typed values such as the storage directory, the embedding connection and component options wait for **Apply**. A Provider's reusable service fields (endpoints, credentials, executables) live in the Provider registry, not in Mnemon's YAML; enabling or saving a Provider discovers its namespaces into **Memory Spaces → Overview**, and turning it off removes only those local mappings. Other advanced settings are edited in YAML.

OpenViking user keys without admin access can opt into one-owner discovery using the service field `discoveryUser` together with `endpoint`, `apiKey`, and `account`. Leave it empty to retain admin enumeration. These service fields stay in the Memory Spaces provider registry; they are not new top-level Mnemon YAML settings. See [OpenViking setup and compatibility](../guides/memory-providers.md#operational-boundaries).

## Complete Example

```yaml
mnemon:
  runtimeUserScope: storage # storage | global
  # dataDir: ~/mnemon-data       # global storage root
  # cliPath: /opt/homebrew/bin/mnemon
  # store: legacy-store          # compatibility discovery hint, not a regular routing target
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
    # followConversation: true # with inherit: Follow the conversation
    # provider: deepseek # required for fixed
    # model: deepseek-chat # required for fixed
  remoteAccess: read-only # remote management: read-only | trusted-host
```

## Options

| Setting | Default | Range | Implementation Semantics |
|---|---:|---|---|
| `storageScope` | `global` | legacy value accepted | Compatibility field only; 3.0 uses one global storage root and ignores it at runtime |
| `runtimeUserScope` | `storage` | `storage` / `global` | Keeps USER.md in the data directory with MEMORY.md, or uses USER.md from the default global root while MEMORY.md and the other layers stay in the data directory |
| `dataDir` | unset | absolute path, `~`, or `~/...` | Optional single global storage root; when unset, resolves through `MNEMON_DATA_DIR` and then `~/.mnemon` |
| `cliPath` | auto-discovered | executable path | Explicitly selects the Mnemon CLI |
| `store` | unset | `[A-Za-z0-9][A-Za-z0-9_-]*` | Compatibility discovery/preference hint for legacy Stores; semantic operations are routed through Memory Spaces |
| `timeoutMs` | `10000` | 100–120000 ms | Hard timeout for a single CLI call |
| `defaultRecallLimit` | `10` | 1–50 | Default recall count for the service and UI; individual entry points may impose a lower limit |
| `runtimeMemory.memoryLimitBytes` | `10240` | 1–1048576 bytes | UTF-8 byte limit for the complete `MEMORY.md` projection |
| `runtimeMemory.userLimitBytes` | `4096` | 1–1048576 bytes | UTF-8 byte limit for the complete `USER.md` projection |
| `runtimeMemory.maintenanceMaxTokens` | `8192` | 1–1000000 tokens | Completion-token budget for Runtime migration and compaction workers; does not change the metadata-maintenance budget |
| `embedding` | `{ enabled: false, endpoint: http://localhost:11434, model: '', apiKey: '', protocol: auto, timeoutMs: 3000, circuitCooldownMs: 60000 }` | enabled + HTTP(S) endpoint + model + optional apiKey + protocol (auto/ollama/openai) + timeoutMs/circuitCooldownMs | When enabled with a non-empty model, the Host injects endpoint/model/key/protocol into Mnemon CLI children and may rerank local-fusion candidates through the same endpoint; an empty model fails open to the local fusion order. Timeout/HTTP/dimension failures open a cooldown circuit and return the fusion order unchanged; API keys are redacted from diagnostics and outbound text. When disabled (default), inherited `MNEMON_EMBED_*` variables are stripped, a fail-fast endpoint is injected, and no cloud HTTP request or vector sidecar file is created. Example models such as `granite-embedding:278m` or `nomic-embed-text` are user-supplied choices, never hardcoded defaults |
| `memoryTopology.layers.<id>.enabled` | `true` for the three defaults | boolean | Legacy layer flag. A Source's switch on the board turns its DSH Entry on or off and turns this flag back on with it; the flag is used when the components cannot be read. Turning a Source off never deletes or migrates data |
| `memoryTopology.layers.<id>.participation` | per layer | `off` / `manual` / `automatic` for `recall`, `write`, `projection`, `maintenance` | How a layer takes part in each kind of work under the Layered strategy |
| `memoryView.strategyTypeId` | unset | Strategy type id, for example `default-three-tier` | The selected main strategy, written by the **Main strategy** selector; overrides `memoryTopology.strategyId` |
| `memoryView.entries.<entry>.config` | `{}` | the options a component declares | Options saved from a component's page. On/off is not stored here: DSH's plugin manager writes it as the Entry's `disabled` row in the profile patch, and earlier saved choices are moved there once |
| `persistenceStrategy` | `{ mode: manual }` | `manual` / `automatic`, `providerId`, `prompt`, `rules` | Provider for new spaces: when a task Agent creates a Memory Space, one fixed Provider, or smart selection with allowed Providers, data boundary, required capabilities and preference; existing spaces are still chosen by name and description |
| `recallQuality.policy` | `strict-v1` | registered policy id | Deterministic policy applied before recall content is serialized to an Agent or client |
| `recallQuality.lowScoreThreshold` | `0.25` | 0–1, below high threshold | Normalized scores below this boundary are removed by `strict-v1` |
| `recallQuality.highScoreThreshold` | `0.6` | 0–1, above low threshold | Retained normalized scores at or above this boundary are labeled high relevance |
| `recallQuality.candidateMultiplier` | `3` | 1–5 | Expands each Provider request before filtering, capped by the service limit of 50 candidates |
| `recallQuality.maxMediumResults` | `4` | 0–50 | Maximum medium-relevance rows admitted by `strict-v1` after all high-relevance rows |
| `recallQuality.maxRankedResults` | `4` | 0–50 | Maximum Provider-ranked rows without calibrated confidence admitted by `strict-v1`; interleaved with medium rows by rank |
| `recallQuality.maxUnknownResults` | `2` | 0–50 | Maximum unscored or undeclared-scale rows admitted by `strict-v1` after scored evidence |
| `retrieval.maxConcurrentReads` | `4` | 1–32 | Maximum concurrent `--readonly` Mnemon CLI reads; writes and migrations still serialize under the global memory storage lock |
| `retrieval.briefExcerptChars` | `240` | 40–2000 | Excerpt length requested with `--brief` for candidate screening; selected results are hydrated to their full stored bodies before returning |
| `retrieval.yuanjiHintMinScore` | `0.3` | 0–1 | When recall is empty or its top confidence is below this floor, append a short `yuanji_search` historical-session search suggestion to the result hint |
| `retrieval.localFusion.enabled` | `true` | boolean | Enables the local zero-model lexical/exact/relation/time fusion index when embeddings are disabled or unavailable; failures fall back to the CLI with a source hint |
| `retrieval.localFusion.dbPath` | `''` | absolute path, `~`, or empty | Sidecar SQLite index path; empty derives `tingfeng-lexical-index.sqlite` under the resolved `dataDir`. The Mnemon database is only opened read-only |
| `retrieval.localFusion.syncIntervalMs` | `15000` | non-negative ms | Minimum interval between source-fingerprint checks and incremental sidecar refreshes |
| `retrieval.localFusion.topK`, `rrfK`, `weights` | `4`, `60`, `{ lexical: 1, exact: 0.8, relation: 0.6, time: 0.4 }` | ranges applied by the configuration schema | Candidate depth per signal, RRF smoothing constant, and per-signal weights for local fusion |
| `retrieval.localFusion.linkDiscount`, `mmrThreshold`, `importanceWeight` | `0.7`, `0.85`, `0.05` | 0–1 | One-hop relation propagation discount, near-duplicate similarity threshold, and stored-importance boost |
| `routingGuidance` | `true` | boolean | Whether to register an additional tiered-routing system section |
| `lifecycleEnabled` | `true` | boolean | Whether to enable the pre-step cue |
| `recallMode` | `guided` | `guided` / `off` | Whether to inject one durable on-demand recall cue per session; does not remove explicit recall |
| `writebackMode` | `guided` | `guided` / `off` | Whether to inject one durable runtime-memory cue per session; does not remove explicit writes |
| `idleReviewMs`, `idleReview.*` | Removed | — | 3.0 removed the background idle-review engine entirely; legacy Profile keys remain accepted for compatibility but start no timer, model call or behavior |
| `displayMode` | `sidebar` | `sidebar` / `builtin`; legacy `buildin` accepted | Where the Memory System opens: standalone Sidebar or a conversation tab using the same workspace UI; legacy spelling is migrated to `builtin` |
| `tabEnabled` | `true` | boolean | Whether to mount the selected entry and workbench; Host RPC, commands, and Agent tools remain registered when off |
| `writeEnabled` | `true` | boolean | Whether to expose semantic write tools, write RPC, and write commands |
| `syncEnabled` | `false` | boolean | Whether this installation syncs to a Git repository at all. Off by default, and off is silent: the Storage row is a title and a switch, no status is read and no Git command runs. Repository, branch, directory, commit identity, token and automatic sync interval (`autoBackupMinutes`) stay in `state/sync-git.json`, never here |
| `taskAgentModel` | `{ mode: inherit }` | `inherit` / `fixed`; `followConversation`: boolean | Model route for independent task Agents: `inherit` (**Follow global**), `inherit` with `followConversation: true` (**Follow the conversation**), or `fixed` (**Custom**) with both `provider` and `model`. See [Background Task Agent Model Route](#background-task-agent-model-route) |
| `remoteAccess` | `read-only` | `read-only` / `trusted-host` | Startup-only grant for non-loopback Mnemon management, enforced by the API Gateway projection |
| `conversationInteraction.turnBar` | `true` | boolean | The turn memory bar under replies; applies at once |

| `conversationInteraction.saveAction` | `true` | boolean | The **Save to memory** action and confirmation on finished replies; applies at once |

Every value is saved under the `mnemon` entry and applies live. The UI's `mnemon-ui` settings are stored as `conversationInteraction`, and memory composition as `memoryView`. The storage root switches atomically only after the new runtime graph initializes successfully.


### Runtime Memory budgets

In **Plugins → dsh-tingfeng → Runtime memory → Capacity limits**, set the user-profile and working-memory limits in bytes, then choose **Apply**. Each accepts an integer from 1 to 1048576; **Discard changes** restores the saved values. The defaults remain 4096 bytes (4 KiB) and 10240 bytes (10 KiB). This form preserves the separate maintenance-token budget.

Long conversations can raise the two runtime memory byte limits and the bounded migration/compaction worker budget without patching generated package files:

```yaml
mnemon:
  runtimeMemory:
    memoryLimitBytes: 20480
    userLimitBytes: 10240
    maintenanceMaxTokens: 32768
```

The defaults preserve the released 10240 / 4096 / 8192 behavior. Saving the block builds a new runtime generation, so subsequent Runtime reads, writes, capacity maintenance, and Mnemon Pack validation use the same limits. Existing entries and the `memories.json` format are unchanged. Lowering a byte limit below current usage does not delete data; the Runtime view reports the over-capacity state and further writes require compaction or a higher limit. Rollback only requires removing the block or restoring the defaults.

Storage byte limits count entry content and delimiters. The model snapshot's importance and age annotations do not consume storage capacity; they do consume the Strategy's existing projection character budget. They add no ranking, relevance filter or separate configuration.

Automatic Runtime Actions, such as runtime capacity maintenance, can retain or raise an existing entry's importance but cannot lower it. Capacity planning and compaction preserve the same rule. A replacement receipt says when the original importance was retained. Explicit edits on the Runtime memory page can still lower importance. Existing saved entries are not reclassified.

The Runtime memory page shows each file's size against its limit.

**Runtime memory with USER.md and MEMORY.md against their default limits**

### Mnemon Native embeddings

Finder- and Dock-launched macOS applications do not normally inherit interactive shell startup files. Enable **Manage embedding settings in DSH** under Mnemon Native to make the saved values authoritative for every Mnemon child process instead:

```yaml
mnemon:
  embedding:
    enabled: true
    endpoint: http://127.0.0.1:11434
    model: qwen3-embedding:0.6b
```

For an OpenAI-compatible server, point the endpoint at its `/v1` base URL; Mnemon automatically switches from the Ollama protocol to the OpenAI protocol (`/v1/embeddings`). Fill in `apiKey` for services that require authentication; it is sent as a Bearer token. For compatible endpoints that do not end in `/v1`, set the protocol explicitly with `protocol: openai`:

```yaml
mnemon:
  embedding:
    enabled: true
    endpoint: http://127.0.0.1:8080/api
    model: bge-m3-mlx-8bit
    apiKey: sk-...
    protocol: openai
```

The Host copies its normal process environment and then overwrites `MNEMON_EMBED_ENDPOINT`, `MNEMON_EMBED_MODEL`, `MNEMON_EMBED_API_KEY`, and `MNEMON_EMBED_PROTOCOL` for the child only (`protocol: auto` injects no protocol variable and leaves Mnemon's `/v1` auto-detection in charge). It does not modify the desktop session, `launchctl`, shell files, or Mnemon's persisted data. Saving swaps to a new runtime graph, so later calls use the new values without restarting DSH. With `enabled: false` or an omitted `embedding` block, dsh-tingfeng supplies no override: inherited variables and Mnemon's built-in defaults keep their previous behavior. `MNEMON_EMBED_DIMENSIONS` remains an advanced inherited environment setting.

The endpoint must be an absolute HTTP(S) URL without credentials, query parameters, or a fragment. Mnemon sends memory and query text to this service; the API key is stored in the DSH settings file like other settings, and a remote plain-HTTP endpoint exposes that text in transit, so use a trusted loopback endpoint or HTTPS. **Test status** requires Mnemon CLI 0.2.13 or newer and runs the effective `mnemon embed --status` command for every existing Mnemon Native Store. It reports whether the selected model produced a nonempty synthetic probe vector, the resolved protocol when reported, and stored-vector coverage without backfilling or changing memories. Older or unrecognized CLI versions get an upgrade instruction instead of a success result; `ollama_available` alone proves only provider reachability. A 100% coverage value describes existing vectors, not the current model's usability or their compatibility with that model. The synthetic probe sends no stored memories and follows the configured provider's normal billing and timeout behavior. Save pending edits before testing so the check cannot claim an unsaved value is active.

### Memory Source switches

Each memory Source has one switch in **Memory composition**. It turns the Source's DSH Entry on or off through DSH's plugin manager, which saves the choice as the Entry's `disabled` row in the profile patch. On permits the main strategy to use the Source when needed; it does not force recall or writes on every turn. Off stops that Source's context injection, tools, background work and data-plane Web and RPC operations together.

The Host registers a named tool family while at least one live Source with that `manifest.typeId` is registered globally. 3.0 registers exactly 7 named tools for the model (`mnemon_recall`, `mnemon_remember`, `mnemon_forget`, `mnemon_link`, `mnemon_runtime_memory`, `mnemon_document_search`, `mnemon_document_manage`); the generic View routing tools are removed. A workspace's narrower View or the legacy layer flag still controls execution authority and does not remove another workspace's global tools.

On initial Loader-managed startup, named families wait for `Loader.await()` and publish in historical registration order. The result tool is available immediately. Later activation appends the returning family without restarting surviving registrations. DSH independently orders the model wire schemas.

Configuration transactions publish only their final Source set, including rollback, so intermediate unload/reload steps do not change model schemas. Existing Agents observe the ordinary DSH tool-registry updates on their next model request. Delegated children allow only currently registered task tools; a write is skipped when no applicable Runtime or Documents target remains.

**Memory composition with one switch per memory Source and enhancement**

Turning a Source off is reversible routing state, not deletion. Its Memory System page stays, marked **Not running**, and does not read the data plane; Status and the management directories stay observable. Turning it on again uses the original directories and data. The last running Source cannot be turned off. The legacy `memoryTopology.layers.<id>.enabled` flag is turned back on with the Source and is used only when the components cannot be read.

The WebUI reads Source instances from the live management catalog, so a new Source needs no frontend change. Source type ids select configuration; a Strategy selects exact instance keys. Settings update under a revision fence, and candidate compilation must succeed before replacement. Core and Source boundaries recheck capability, scope and current authority.

### Recall quality policies

`strict-v1` applies the 0–1 thresholds only to Providers that explicitly declare calibrated `normalized-relevance` scores. It drops non-positive and below-threshold normalized scores, keeps high-relevance results first, then admits medium and `ranked` results in the existing fused order under separate limits (four each by default). At most two unscored or undeclared-scale results follow. The requested result limit always applies; the policy does not fill it with weak evidence. `balanced-v1` puts low-score rows after primary evidence, while `exhaustive-v1` preserves finite scored rows for inspection.

Hindsight's boosted final rank and OpenViking's raw similarity use `provider-native` semantics. Their finite scores retain the Provider's result order in the bounded `ranked` tier, even when above 1, without a `normalizedScore`. This tier supplies ordered candidates, not a confidence guarantee. Global relevance thresholds do not calibrate these scales; tune `maxRankedResults` (zero disables this lane) to control admission. Cross-Provider fusion uses rank, never raw score magnitudes. No clamp or per-query min/max transform manufactures high relevance from unrelated candidates.

A normalized Provider returning a score above 1 also enters `ranked`, with reason `out-of-range-score` and `source.quality.outOfRange` diagnostics. `source.quality.ranked` counts ranked candidates; `unscaled` counts undeclared scales separately, and `unscored` counts absent scores. Non-finite scores are rejected. Update the Source and affected Providers together: an older Source safely treats the new native declaration as unknown-scale, but retains the old admission limit. No stored memories or credentials are changed.

These pure recall-quality policies belong to the Memory Spaces Source. Configuration selects a policy ID shipped by that Source. Its internal registration function is not a public plugin API; custom retrieval belongs behind the public Source/Provider contracts. Invalid limits, decisions, or selections fall back to `strict-v1`; an unknown configured id rejects the candidate runtime graph. Filtering counts are returned as structured `source.quality` statistics and are not appended to Agent hints.

### Browser authentication

DSH owns browser authentication or pairing and Host/Origin validation. Remote pages use the namespaced API Gateway; local loopback clients and DSH desktop windows (`dsh-app://app/`) use their own channels, and an application page counts as remote only when DSH declares a transport for it that does not own the Host. Mnemon's Gateway projection separately enforces `remoteAccess`: `read-only` allows ordinary reads, narrow activation and settings inspection, but rejects writes, ZIP operations, View mutations and settings changes. Settings snapshots report `writable: false` without the `trusted-host` grant. Restart DSH after changing this startup-only policy. DSH `trustedHosts` does not replace HTTPS or deployment access controls. `writeEnabled=false` is a product-level read-only mode, not a substitute for transport authentication.

For the complete proxy, launch-token, trusted-authority, restart and verification workflow, see [Cloud-hosted WebUI](../guides/operations.md#cloud-hosted-webui).

## Storage Root

<a id="storage-scopes"></a><a id="workspace"></a><a id="workspaces"></a><a id="choose-a-cross-agent-sharing-scope"></a>


3.0 uses a **single global memory root** for Runtime, Documents and Memory Spaces. There are no workspace-scoped or custom-pack sub-libraries at runtime.

- Root resolution order: `dataDir` -> `MNEMON_DATA_DIR` -> `.mnemon` under `os.homedir()`.
- Legacy `storageScope` (`workspace` / `workspaces` / `custom`) and `customPacks` keys are accepted in existing YAML so old profiles do not fail validation, but they are deprecated and ignored (one deprecation log line on startup). The plugin never writes `<root>/workspaces/<hash>/` sub-libraries and never deletes any pre-existing `workspaces/` folders on disk.
- `excludedWorkspaces` is unrelated to storage splitting: it only filters which session workspaces participate in memory recall/write behavior and still works.

### `global` (fixed)

All sessions share the one global root above. ZIP export/import backup in **Settings → Common** backs up and restores this global library (never workspace subdirectories). For `dataDir` placement and permissions, use an absolute path (or `~/...`).

### `custom` (`dataDir` override)

If you want the single global library stored elsewhere, set `dataDir` directly (or use the global storage card in Settings):

```yaml
mnemon:
  dataDir: /absolute/path/to/mnemon-data
```

`~` and `~/...` are allowed. Relative paths are rejected. Changing `dataDir` switches which directory is read; it never moves or deletes data in the old directory automatically — back up or copy files manually if you migrate them.


## CLI Discovery Precedence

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

An explicit `cliPath` accepts either a path or a command name on PATH (for example, `mnemon`). Status checks and execution share the discovery rules and recognize CLI installation/removal on recheck without restarting DSH. If the explicitly configured command is unavailable, calls report a launch error rather than silently selecting another CLI. Windows discovery accepts regular `.exe` files and the verified official npm `mnemon.cmd` launcher. npm launchers are invoked through Node without a shell; arbitrary `.cmd` and `.bat` wrappers remain excluded. After migrating to npm, update any explicit CLI override to the npm launcher and verify the executable path in **Status → Check versions**.

## Compatibility Store Hint Precedence

```text
config.store
  -> MNEMON_STORE
  -> <storageRoot>/active
  -> default
```

After the Memory Space directory has been established, long-term semantic operations use explicit Memory Space IDs and do not rely on the global active Store for routing.

## Background Task Agent Model Route

Tidy names and descriptions, Ask Agent, Provider smart selection for new spaces, and manually triggered memory reconciliation and space metadata maintenance create a clean independent top-level task Agent; Save to memory, Memory Spaces writes and Document archive are mechanical direct operations and create no task Agent. It uses the selected workspace as its cwd, works even when no main Agent session is selected, and does not inherit the main conversation history. Finishing the task disposes the Agent instance; session records already saved by DSH remain on disk, and Mnemon does not automatically delete them. DSH keeps its session with the origin it gives its own subagents, so neither the sidebar nor the ACP session list shows it as a conversation ([#435](https://github.com/omdsh-dev/dsh-tingfeng/issues/435)).

**Background tasks → Task Agent model** on the Layered strategy's page offers three choices for these task Agents and background maintenance workers:

- **Follow global** (`mode: inherit`, the default) gives the task Agents the DSH Provider / Model selected for new sessions, which DSH sets to the model last picked in any conversation, then falls back to a complete route from the current available main Agent. The other workers a conversation delegates take that conversation's route.
- **Follow the conversation** (`mode: inherit` with `followConversation: true`) uses the route DSH gives the conversation that asked for the work to its own delegated work: the provider, model and reasoning effort of its last request, or the route it was created with before the first. While that conversation is not open, it follows global. `followConversation` is a key of its own, so a release without it reads the route as **Follow global**.
- **Custom** (`mode: fixed`) stores a complete Provider + Model, both required, and overrides only Mnemon background tasks; it does not change the conversation Agent. It also pins the bounded workers for answer, provider placement, migration, compaction, metadata maintenance and manual memory reconciliation.

When semantic judgment requires a bounded worker inside that task Agent, such as the smart selection of a Provider for a new space, the worker inherits the task Agent route. Conversation Recall and Related are direct Host reads and use no model route.

```yaml
mnemon:
  taskAgentModel:
    mode: fixed
    provider: deepseek
    model: deepseek-chat
```

DSH's live catalog reports each model's input modalities, and the picker labels image-capable models **Image input**. Choosing one does not make Mnemon background jobs ingest images: Tidy names and descriptions, Ask Agent, smart selection and manual memory reconciliation still submit text and bounded evidence. In the main conversation, DSH-owned image blocks keep their attachment references when dsh-tingfeng adds lifecycle guidance, while activity thresholds count text blocks only. Raw image bytes are never copied into runtime memory, documents or memory spaces.

When the active Strategy does not drive runtime capacity maintenance, **Memory System** names the unavailable workflows even without a selected conversation. 3.0 ships only the Layered strategy, which drives capacity maintenance. The settings page explains this dependency; manual actions keep their existing permissions.

## Cold-library short handles

A cold-library entry is addressed in Mnemon by a 36-character UUID, and a rewrite produces a new UUID — the CLI has no update, so a rewrite is a new row plus a soft-delete of the old one. Using that UUID as the daily retrieval entry point does not hold up: it cannot be remembered, and it changes when the entry is reorganised.

**Short handles** give each entry a `Z001`-style handle. **A handle points at the current row; it is not a stable identity.** New entries in `default` get a fresh handle; deleting an entry through plugin tools or rebuilding the index cleans up mappings that point at rows no longer present. The `next` counter never decreases, so freed numbers are **not handed out again automatically**. To keep a handle across a rewrite, repoint the existing key to the new UUID before deleting the old row.

| Key | Default | Range | Meaning |
|---|---:|---|---|
| `shortIds.enabled` | `false` | boolean | Maintain the handle table and recognise handles at the retrieval entry point |
| `shortIds.prefix` | `Z` | non-empty string | Handle prefix |
| `shortIds.digits` | `3` | 1–9 | Digits after the prefix, zero-padded |

The table lives in the storage root as `short-ids.json`, beside `runtime/`, `documents/` and `skills/`, and is **not included in ZIP backup archives**: two machines may hold different handles for the same entry. A host upgrade replaces the package directory and does not touch this file.

### How a handle is recognised

`mnemon_recall` checks whether its argument is a handle (prefix plus a fixed number of digits, **case-insensitive**) before running a normal retrieval. A match is resolved in two steps: the table turns the handle into a UUID, then `mnemon show` fetches that entry. Results carry `mode: handle` and `score: 1`, matching an exact hit.

**An unrecognised handle falls back to normal retrieval rather than erroring or returning nothing**: text shaped like a handle may really be what is being searched for. A handle that no longer exists takes this path.

**Handles work only in the plugin's tools.** `mnemon` is a third-party CLI that knows nothing about handles, so running a retrieval from a shell with a handle still does an ordinary lexical match and returns unrelated rows. **Keep using anchor words for batch and scripted work** rather than depending on handles.

```yaml
mnemon:
  shortIds:
    enabled: true
    prefix: Z
    digits: 3
```

## Cold-library index generation

A hand-maintained index rots, and it rots silently: an entry is renamed or a group gains a row, and the table keeps describing the previous version. The work splits in two — **deciding what an entry is about** needs a person or a model, while **keeping the table in step with the library** is bookkeeping, and bookkeeping should be automatic.

When enabled, the plugin rewrites the region between two markers in the index file whenever the library changes. Hand-written sections outside the markers — how to search, what tends to go wrong — survive unchanged.

| Key | Default | Range | Meaning |
|---|---:|---|---|
| `indexSync.enabled` | `false` | boolean | Generate the index block |
| `indexSync.targetPath` | empty | path | Index file; empty disables generation |
| `indexSync.debounceMs` | `60000` | 0–3600000 ms | Quiet period after the last change, then one write |
| `indexSync.summary.provider` | `none` | `none` / `ollama` | Description source: a local model, or **no model at all** |
| `indexSync.summary.endpoint` | `http://127.0.0.1:11434` | HTTP(S) URL | Endpoint used when `ollama` |
| `indexSync.summary.model` | `qwen3.5:4b` | model name | Model used when `ollama` |
| `indexSync.summary.maxChars` | `60` | 10–200 | Character cap for one description |
| `indexSync.summary.maxInputChars` | `800` | — | Prefix length of the entry body sent for summarising |

The quiet period is not a fixed interval but a **deferred write**: a run that merges six entries changes the library six times, and writing each time would rewrite one file six times and expose five intermediate states. The write happens once the library has stopped moving. A caller that needs the index immediately calls `flush()`, which writes now and cancels the timer. Debounced rebuilds are triggered by plugin writes/deletes in the `default` space (`mnemon_remember`/`mnemon_forget`, `/mnemon` write commands, and the web Save-to-memory action) and at host startup; writing through the Mnemon CLI directly does not trigger the callback.

### Three checks before writing

The index is **injected every turn**, which makes its failures worse than those of an ordinary generated file: **a stale index is repaired by the next successful run, but a wrong index keeps being repeated to the model** until someone notices. The rendered block is therefore checked before it reaches disk, and **any failure means nothing is written** — the previous file is kept and the reason is reported:

- **Row count** — the number of data rows equals the number of entries read;
- **Non-empty handle** — no blank handle and no placeholder dash;
- **Description does not restate its title** — a description that paraphrases its own title carries no information, and that row falls back to the body.

All three shapes occurred in testing: a row matcher that assumed a leading backtick dropped every row without a handle, and the count no longer matched; and the model occasionally returned the title reworded as a description.

### Without a local model

`provider: none` calls no model. Descriptions are taken in a fixed order: a summary line on the second line of the body → the first second-level heading (with leading numbering such as a section marker or `3.` stripped) → the first sentence of the body (skipping parenthetical notes, table rows and code blocks) → the entry title.

**Writing a summary line in the body gives a good description on a machine without a model.** When a model is available it still wins: distilling 800 characters beats a hand-written line. That input length is measured, not chosen — 1200 characters produced a shallower description than 800, because the model spent its budget summarising the whole text instead of naming the point.

With `provider: ollama` and no running service, **each run waits out the timeout** (about 20 seconds) before falling back; `none` returns immediately. Machines without a local model should set `none` explicitly.

```yaml
mnemon:
  indexSync:
    enabled: true
    targetPath: <path to the index file>
    summary:
      provider: none
```

## Write gate

A skill enters context only when the `skill` tool opens it. A rule recorded in memory saying "read it before writing" was measured and long went unexecuted — having read a rule is not the same as following it. **The gate replaces remembering with being stopped.**

| Key | Default | Range | Meaning |
|---|---:|---|---|
| `skillGate.enabled` | `false` | boolean | Enable the gate |
| `skillGate.instruction` | empty | ≤600 characters | Custom refusal text; empty uses the built-in English one |

The rule is **once a skill is read in the session, writes are allowed for the rest of the session**. Calling the `skill` tool flips the gate open for good in that session. Only before that read does it fall back to refusing at most the first write of each model turn and allowing an immediate retry — because DSH's "turn" is one loop iteration, not one user turn, and re-arming every turn made reading the skill once stop working after one loop.

**Writes only, and two kinds of targets**:
- **The four memory/document mutation tools**: `mnemon_runtime_memory`, `mnemon_remember`, `mnemon_forget`, and `mnemon_document_manage`. Read-only tools (`mnemon_recall`, `mnemon_document_search`) are never refused.
- **Four rule/projection files**: the two runtime-memory projections (`.mnemon/runtime/MEMORY.md` and `.mnemon/runtime/USER.md`) and the two rule files (`~/.agents/AGENTS.md` and `~/.dsh/AGENTS.md`). Every other path stays writable — scratch files are not gated.

Shell writes are covered too, and the criterion is the **destination**, not whether the command mentions a file name:

| Command | Result | Why |
|---|---|---|
| `cp <guarded file> /tmp/bak` | allowed | destination is the temp directory; the source is not a destination |
| `cat <guarded file> > /tmp/x` | allowed | same |
| `sed -n '1,20p' <guarded file>` | allowed | `-n` only prints |
| `echo x > <guarded file>` | refused | destination is a guarded file |
| `cp /tmp/x <guarded file>` | refused | destination is a guarded file |
| `sed -i 's/a/b/' <guarded file>` | refused | in-place rewrite |

**This is the part of the feature most likely to be got wrong.** An early version keyed on whether the file name appeared in the command, so backing up the index — the routine that editing it depends on — was refused. Filling in the PowerShell verbs then treated every path parameter as a destination, so reads were refused. Last, the redirection patterns used whitespace that could cross a newline, letting a redirection on one line take its path from the next. **The criterion is always the destination.** Read the reason above each pattern in `skill-gate.ts` before changing this table.

**Known limit**: writing through an interpreter expression or a helper script gets through, and always will. Parsing the destination of an arbitrary program is not possible, and every widening costs a false refusal on a read — the gate exists to make the skill be read, not to stop a determined writer.

```yaml
mnemon:
  skillGate:
    enabled: true
    instruction: ""
```

## Provider Requirements

Regular workers prefer `spawn`. If no provider has that name, another provider that does not inherit the parent's context can be selected when it limits depth (`depthLimit`) and gives the child its own instructions and tools:


Every child reports through one stable `mnemon_subagent_result` tool, with a revocable `requestId` issued for that child: it returns `{ requestId, result }`, and the Host validates `result` against that operation's schema and rejects stale or foreign submissions.

Background idle review was removed in 3.0. Legacy `idleReview*` keys never start background review runs.

## Read-Only Configuration

```yaml
mnemon:
  writeEnabled: false
```

Effects:

- Model write tools are not registered;
- write and activation RPCs remain registered, with memory mutations rejected at the Host boundary;
- `/mnemon remember` and `/mnemon forget` are rejected;
- Source management and model actions cannot bypass the Host write restriction.

This is feature-level read-only behavior, not a read-only filesystem mode: the Runtime controller may still initialize or repair projections, Document search updates LRU access times, and Mnemon read commands may trigger upstream database migrations. Do not treat `writeEnabled=false` as a safety guarantee for read-only mounts.

## Switch Interactions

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

## Entry Placement: `displayMode` and `tabEnabled`

Memory System defaults to Sidebar, opening a dedicated center-column workbench with a minimal, logo-free skin aligned with official DSH panels. Set `displayMode: builtin`, or choose **Conversation tab** under **Interface → Memory System opens in**, to put that same workspace in the current conversation's `conversation.view` tab instead. Pages, navigation, dialogs, and styling remain shared; there is no separate builtin UI. Theme authors can use the [supported surface selectors and custom properties](../guides/ui-guide.md#theme-skin-overrides) in either placement.

The sidebar entry follows DSH's native Plugins row for styling, collapsed icons and selection. Clicking it again keeps the workspace open; **Back to chat** or Escape returns to the current conversation. Selecting Plugins, another native panel or New Session switches the main panel. Switching to the task board or SSH synchronizes both visibility and entry state, so a missed peer activation notification cannot prevent reopening Memory System.

The conversation tab omits the header's storage-mode badge, workspace picker and alignment controls. Every read, write, and independent task request follows its owning session through the existing Host routing:


The existing `runtimeUserScope: global` exception still keeps USER.md global. Changing placement does not change scope, migrate memory data, or revive the old builtin navigation. A placement change applies when selected.

The canonical spelling is **`builtin`**. Historical `displayMode: buildin` preferences are accepted, and runtime and UI state normalize them to `builtin`. On startup and external settings changes, the Host rewrites that one field through DSH's revision-fenced settings writer. Old-client RPC writes also persist `builtin` directly. Other fields and document comments are preserved; an explicit newer Sidebar choice wins a concurrent migration.

Saving on the `dsh-tingfeng` page under Plugins updates the current UI immediately. On loopback pages the Client also follows DSH's settings document: a save from another window, or a profile edit the Host reloads, shows up without a browser reload. Remote pages do not receive DSH's settings mirror; reload them to observe changes made elsewhere.

If the old value comes only from a composition profile, migration saves a canonical user-setting override instead of rewriting the profile file. A read-only settings provider still recognizes the alias but is not written; a persistence failure is reported in the Host log without disabling the normalized entry.

`tabEnabled=false` removes the selected entry and workbench live; enabling it again restores the configured placement. The two entries are mutually exclusive. Host RPC, commands, and tools remain registered, so an Agent or command already in progress stays valid. The turn memory bar and Save to memory stay controlled by their own Interface switches and navigate to the selected placement.

## Profile Patch Overrides

The bundled `cordis.patch.yml` provides the default config row. A DSH profile configuration with the same ID may replace that row as a whole. Do not add only `cliPath` to a final profile patch: use `MNEMON_CLI_PATH` or the `mnemon.cliPath` user setting instead. When a profile patch must be customized for another reason, retain every key that must remain enabled instead of assuming a deep merge.

A `remoteAccess` override for authenticated Gateway management is one such whole-row customization. Use the complete, upgrade-aware example in the [remote management procedure](../guides/operations.md#remote-management), preserving the rest of the current configuration; a standalone `config: { remoteAccess: trusted-host }` fragment replaces those other fields.

## Common Configurations

Global storage root override:

```yaml
mnemon:
  dataDir: /Volumes/AgentData/mnemon
```

An explicit Windows CLI path:

```yaml
mnemon:
  cliPath: 'C:\Users\alice\AppData\Local\Programs\mnemon\mnemon.exe'
```

A custom data volume and a longer CLI timeout:

```yaml
mnemon:
  dataDir: /Volumes/AgentData/mnemon
  timeoutMs: 30000
```

Keep explicit tools while disabling lifecycle behavior:

```yaml
mnemon:
  lifecycleEnabled: false
```

Disable only background writeback decisions:

```yaml
mnemon:
  writebackMode: off
```
