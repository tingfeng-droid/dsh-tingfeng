# Web, Headless, Tools, Commands, and RPC

[简体中文](../../zh-CN/reference/interfaces.md) | **English** | [Documentation](../README.md)

This page is an integration reference. For daily use, start with the [Sidebar and conversation UI guide](../guides/ui-guide.md).

## Memory space naming and compatibility

The product term is **memory space** (Chinese: **记忆空间**). The Source exports `MemorySpace`, `MemorySpaceView`, `MemorySpaceCatalog`, and corresponding request and metadata types. Previously published `MemoryBody*` types remain deprecated aliases with the same shapes.

Existing v0.5.x identifiers such as `body-directory`, `memoryBodyId`, and `memoryBodyIds` still refer to memory spaces. They remain stable for installed tools, Source pages, Provider adapters, and persisted Document/Pack lineage. The `.dsh-memory-bodies.json` filename and its `bodies` field are also retained. Renaming the product does not rename user-created spaces, change their IDs, move databases, or alter access grants.

## User-facing entry points

| Entry | Default | Description |
|---|---:|---|
| Sidebar | Yes | The Memory System workbench: Status, Runtime, Documents and Memory Spaces |
| Conversation tab | No | The same workbench inside a conversation, following that session's workspace context |
| Turn memory | Yes | Memory-tool summary under a completed turn, with links to the matching page |
| Save to memory | Yes | Action beside finalized assistant replies; confirmation calls `supervise`, which mechanically writes the candidate verbatim to the `default` Memory Space and returns a settled receipt without starting a task Agent or rewriting the text with an LLM |
| dsh-tingfeng's page under Plugins | Yes | Memory composition, component pages, storage, interface and backup |
| `/mnemon` | — | Conversation command entry |
| Model tools | — | Structured Root Agent read/write entry |

`displayMode` selects `sidebar` (default) or `builtin`, the conversation tab; `tabEnabled` controls whether the selected entry appears. The conversation tab follows that session's workspace context and does not show the Sidebar's workspace picker controls. The two conversation shortcuts are switched independently under **Interface**, stored through the `mnemon-ui` settings namespace as `conversationInteraction`.

## Profile surfaces

| Capability | Web | Headless |
|---|---:|---:|
| Runtime context and lifecycle guidance | Yes | Yes |
| Model tools and independent task Agents | Yes | Yes |
| Session-cwd workspace context (Documents/sourcePaths and retained task Agents; storage is one global root) | Yes | Yes |
| Sidebar / conversation actions | Yes | No |
| Host-to-client RPC | Yes | No |

Headless receives the full model-tool surface. Its task argument is submitted as an ordinary user message, so it does not provide an interactive slash-command dispatcher. Explicit and model-guided writes that finish before the Agent becomes idle are durable.

Model tools, lifecycle hooks, and system scheduling use an `automatic` trigger. User-initiated data-plane operations over Web/RPC use `manual`. Setting a Source to `manual` therefore preserves direct management while denying model tools and automatic projection. `memory-system` and `status` are control-plane observations and remain readable even when a Source is disabled.

## Model tools (7 fixed in 3.0)

The main Agent registers exactly 7 model tools, each validating its parameters strictly (undeclared fields are rejected). The legacy generic View tools and the 9 retired names are listed in the [3.0 migration notes](../guides/migration-3.0.md#retired-tools) and never appear in the model tool list or guidance prompts.

| Kind | Tool | Purpose |
|---|---|---|
| Read | `mnemon_recall` | Recall cold-library memories across activated Memory Spaces, optionally scoped by `memoryBodyIds` |
| Read | `mnemon_document_search` | Search Project Documents, returning bounded snippets |
| Write | `mnemon_runtime_memory` | Write runtime memory (USER.md / MEMORY.md) |
| Write | `mnemon_document_manage` | Document management: `action: 'create'` (`title`, `content`) or `'update'` (`id`) runs inside the turn's Source write proposal; `action: 'archive'` (`id`) uses the mechanical management channel |
| Write | `mnemon_remember` | Mechanical direct write to cold memory: content stored byte-for-byte verbatim, no splitting or added notes; defaults to `default` when `memoryBodyId` is omitted; switched-off or missing spaces fail without auto-activation |
| Write | `mnemon_link` | Mechanical direct write linking two memory entries (`sourceId` and `targetId` required) |
| Write | `mnemon_forget` | Mechanical direct delete with short-handle release (`memoryBodyId` optional; non-default spaces never touch default handles) |

### Mechanical writes and short-handle hooks

- `mnemon_remember`, `mnemon_forget` and `mnemon_link` never spawn an LLM writer child to rewrite content. They go directly through the `SourceSession.mutate` management channel to the Memory Spaces Source and return a compact mutation receipt (no full body, `snapshot` or large path fields).
- A write to `default` allocates a Z short handle and triggers the index debounce callback (`indexSync.debounceMs`, 1 minute = 60000 ms by default). A write to a non-default space allocates no Z handle and does not trigger the default index callback. A committed delete releases its handle and triggers the index hook.
- Advanced space administration (create, rename, switch on/off, merge) lives on the WebUI Memory Spaces page. For full bodies or batch administration from a terminal, run the plugin's CLI wrapper script (see `cliFallback`). Model guidance mentions that wrapper in 1-2 short lines and never names retired tools.


## Tool admission

- **Runtime**: explicit preferences, stable project conventions, environment facts, and high-frequency lessons.
- **Documents**: designs, investigations, procedures, postmortems, or handoffs with complete structure and rationale.
- **Memory Spaces**: stable facts, decisions, and insights that must survive across tasks or benefit from graph relationships.
- **Skip**: questions, guesses, temporary progress, completion logs, raw output, secrets, and ordinary repository facts that are easy to rediscover.

`mnemon_forget` is a destructive semantic action. Use it only on explicit request or after confirming that content is wrong or obsolete. The host enforces this for autonomous workers by excluding the tool from their allowlist; the main agent can still call it when the user explicitly asks.

## Model tools and the Mnemon CLI

Model tools reach cold memory through the plugin's bundled Mnemon CLI (or a custom path set in `cliPath`). Administrators can run the same CLI — or the generated wrapper script — from a terminal:

| Goal | Model tool | Terminal command |
|---|---|---|
| Search cold memory | `mnemon_recall` | `mnemon search "<query>" --data-dir <dataDir>` |
| Read one full entry | Not exposed (keeps long bodies out of context) | Wrapper script `show <entry-id>` |
| Write memory | `mnemon_remember` | Wrapper script `remember "<text>"` (writes `default` by default) |
| Link entries | `mnemon_link` | Wrapper script `link <source-id> <target-id>` |
| Delete memory | `mnemon_forget` | Wrapper script `forget <entry-id>` |
| Status and space list | WebUI Status page / `/mnemon status` | `mnemon status --data-dir <dataDir>`, `mnemon store list --data-dir <dataDir>` |
| Space administration | WebUI Memory Spaces page | WebUI or wrapper script `store ...` |

See [Configuration](configuration.md) for wrapper paths and switches. The bundled CLI works out of the box and needs no global install.


## `/mnemon` commands

```text
/mnemon
/mnemon status
/mnemon recall <query>
/mnemon related <full memory ID>
/mnemon remember <content>
/mnemon forget <exact ID>
```

- Empty `/mnemon` equals `status`.
- `status` is deterministic and starts no model.
- `recall` and `related` read through the live Agent's scoped Source route without spawning a worker. `remember` and `forget` are Host mechanical writes to the `default` Memory Space (`commands.ts:87-105`, `runMechanicalMemoryMutation`); they do not start a task Agent or summarize through a worker.
- Command recall returns at most 10 results.
- `forget` requires one exact ID without spaces.
- `forget` reports deletion only for a `forgotten` receipt; skipped, failed, or unconfirmed results return an error with the operation result summary.

## UI contributions

Everything Mnemon shows inside DSH is registered into DSH's own UI regions. The conversation contributions are additive and replace no official DSH rendering.

| DSH region | Registration | Behavior |
|---|---|---|
| `conversation.chat.turnTail` | list, `id=dsh-tingfeng/turn-tail` | `turn-activity` summarizes `mnemon_*` calls from completed turns, with the items each call read or wrote from the tools' activity metadata; open turns and turns without activity render nothing |
| `conversation.chat.assistant-actions` | list, `id=mnemon-save` | `assistant-message` reads finalized text; confirmation calls `supervise`, which writes the candidate verbatim and mechanically to the `default` Memory Space |
| `conversation.session.header.lineage` | lower-priority copy of DSH's own entry | A task Agent's session header counts that Agent's own tokens, not the log it was forked from |
| `plugins.bundle.config` | keyed, `dsh-tingfeng` | The whole configuration on dsh-tingfeng's page under Plugins |
| `plugins.row.config` | keyed, `dsh-tingfeng#<row>` | The page each shipped component's row opens, with the settings that component contributed |
| `plugins.detail.actions` | list, `id=dsh-tingfeng/open-workspace` | Opens the Memory System from the plugin's detail page |

Skills are a tool component whose page lives in the Memory System's **Tools** group; there is no separate Skills Sidebar entry.

Mnemon declares two keyed regions of its own, both keyed by a component's package name: `mnemon.component.settings`, rendered on that component's page, and `mnemon.component.status`, its card on the Status page. Official and third-party components contribute through the same regions; see [Plugin development](../development/extensions.md).

The assistant-message candidate is editable and long replies are bounded by the UI preview limit. Confirmation calls `supervise`, which mechanically writes the candidate verbatim to the `default` Memory Space and returns a settled receipt; it starts no task Agent.

## Workspace routing

Web workbench requests carry `sessionId` and an optional `workspaceId`. The Host accepts only IDs registered in `workspaceRegistry`:

- deterministic reads and manual maintenance may route to the inspected workspace (`workspaceId`) as workspace context, not as a storage root;
- Agents, tools, commands, and lifecycle hooks still use the Agent workspace context associated with `sessionId`;
- `status.workspaceContext` returns selected / effective workspace paths and `aligned`;
- independent task Agents started from the workbench use the inspected workspace; they do not require the main conversation to match. Conversation tools continue to use their own session cwd and pinned View, not the workbench inspection context.

Profiles without a Web workspace registry, including Headless, have no arbitrary inspection target. Agent execution uses its session cwd as workspace context; storage stays the single global root.

## RPC channels

RPC is an internal Host-to-client bridge, not a stable external HTTP API. Pages and component plugins should use the scoped clients from `dsh-tingfeng/client`; see [Plugin development](../development/extensions.md).

| Channel | Carries | Remote pages |
|---|---|---|
| `/dsh-tingfeng-read` | Status, directories, search and conversation reads | Allowed |
| `/dsh-tingfeng-activation` | Turning one Memory Space on or off | Allowed |
| `/dsh-tingfeng-write` | Every other mutation | Needs `remoteAccess: trusted-host` |
| `/dsh-tingfeng-pack` | Backup export and import | Needs `remoteAccess: trusted-host` |
| `/dsh-tingfeng-sync` | Git repository sync: configuration, push, preview and pull | Needs `remoteAccess: trusted-host` |
| `/dsh-tingfeng-review` | Reconciliation proposals, review opinions and applying an accepted plan | Needs `remoteAccess: trusted-host` |
| `/dsh-tingfeng-settings` | Host and interface settings | `get` allowed; `mutate` needs `remoteAccess: trusted-host` |
| `/dsh-tingfeng-view` | Memory composition reads | Allowed |
| `/dsh-tingfeng-view-settings` | Saving memory composition, installing a component | Needs `remoteAccess: trusted-host` |

Loopback pages call these channels directly, authenticated by the DSH browser session. Remote pages reach the same handlers through DSH's API Gateway: channel `/api`, endpoints `dshMnemon/read`, `dshMnemon/activation`, `dshMnemon/write`, `dshMnemon/pack`, `dshMnemon/settings`, `dshMnemon/view`, `dshMnemon/viewWrite`, `dshMnemon/sync` and `dshMnemon/review`. The Gateway owns Host/Origin validation, browser pairing and the response envelope; Mnemon adds only the `remoteAccess` grant shown above, captured at startup. See [Remote management](../guides/operations.md#remote-management).

The Gateway reaches these handlers through Mnemon's `mnemonRemote` Typert service in the `dshMnemon` namespace; its named remote methods are `read`, `activation`, `write`, `pack`, `settings`, `view`, `viewWrite`, `sync` and `review`. `write`, `pack`, `sync`, `review`, `viewWrite` and the `settings` `mutate` endpoint answer `remote Mnemon management requires remoteAccess: trusted-host` without the grant; `read`, `activation`, `view` and the `settings` `get` endpoint do not need it.

### Read channel

| Endpoint | Behavior |
|---|---|
| `status` / `status-summary` | Service, version, lifecycle, Documents, storage and workspace context, and the current Memory System descriptor; `status-summary` answers without waiting for any Provider I/O |
| `memory-system` | Serving/candidate evaluation, sanitized Source instance descriptors and current participation configuration |
| `versions` | Installed and latest Mnemon CLI and dsh-tingfeng versions and their installation sources |
| `task-agent-models` | Models available to independent task Agents |
| `runtime-memory` | Runtime snapshot |
| `documents` / `document` / `document-search` | Directory, body, and deterministic search |
| `graph` / `bodies` / `body-directory` | Active multi-space graph projection, provider-capability catalog, and fast directory projection |
| `body-reconnect` | Invalidate transient health state and refresh one Memory Space without changing persistent data |
| `provider-services` | Redacted Provider service catalog; configured-secret names may be present, secret values never are |
| `embedding-status` | Mnemon's embedding model and availability, and the vector coverage of each Mnemon Native space with its total |
| `list` / `entities` | Durable content list and entity aggregation |
| `search` / `agent-search` / `related` | Direct retrieval, evidence answer, and relation traversal |
| `turn-activities` / `turn-activity` | Session-wide or single-turn memory-tool activity |
| `assistant-message` | Finalized assistant text by messageId |
| `source-management-catalog` / `source-management-read` / `source-assistance` | Generic Source management: instance catalog, declared read operations, and a read-only assisted search |

### Activation channel

`/dsh-tingfeng-activation` has a narrower request schema than the write channel. Its `body` endpoint accepts only `memoryBodyId`, a Boolean `active`, and the normal session/workspace routing fields; `source-assistance` accepts the same two fields as a confirmed `activation` operation on a Memory Spaces instance. Both control participation in DSH reads and routing without accepting metadata, Provider connection, credential, deletion, or durable-memory mutations. Read-only mode rejects them at the Host boundary.

### Write channel

| Endpoint | Behavior |
|---|---|
| `runtime-memory` | Runtime memory mutation |
| `document` | create / update / archive |
| `supervise` | Mechanically write a candidate verbatim to the `default` Memory Space and return a settled receipt (no task Agent or model call) |
| `remember` / `link` / `forget` | Durable semantic write, relation, and soft deletion |
| `body-create` / `body-update` / `body-delete` / `body-merge` | Create or connect, edit, confirm Native deletion or remote disconnection, and merge Memory Spaces |
| `body-metadata-maintain` | Let a task Agent refresh names and descriptions of 1 to 20 active Memory Spaces |
| `provider-service-update` | Update one Provider service; credentials remain on the Host and the response is redacted |
| `embedding-fill` | Fill in the vectors one Mnemon Native space lacks, through the Host's storage root and embedding settings; runs for at most a minute, in steps of at most ten seconds, and returns how many it filled in and how many remain |
| `source-management-mutate` / `source-assistance` | Generic Source management mutation, and Host-assisted operations confirmed against the Source's current revision. Skills use local deterministic Host/Source file-management endpoints, not a task Agent: read `overview`, `read`, `file`, `trash-preview`, `preview`, `staged`, `staged-file`; write `save`, `invocation`, `rename`, `rollback`, `remove`, `restore`, `purge`, `empty-trash`, `stage`, `install`, `discard-staged` (`src/host/rpc.ts:570-571,579`) |
| `version-update` | Update a named component with Host-fixed commands and arguments |

`provider-services` returns a redacted catalog through the read channel. The settings editor knows which credential fields are configured; it can replace or explicitly clear them without reading saved values back.

With `writeEnabled=false`, the activation and write channels stay registered but mutations are rejected at the Host boundary. The browser also disables mutation controls from the Host's settings snapshot before transport.

### Backup channel

| Endpoint | Behavior |
|---|---|
| `target` | Effective root, scope, and the default root a Default location resolves to |
| `export` | Export a complete ZIP with manifest and SHA-256 checksums |
| `inspect` | Parse and verify an import ZIP, returning component and occupancy preview |
| `import` | Safely merge into the effective root; rejected in read-only mode. Its `runtime` answer reports how many entries the merge added and how many stayed out because this installation had deleted them, and an optional `revive: true` overrules those deletions for this import |

Backups contain private memory, so callers must treat the authenticated DSH browser session as a full Host authority and protect exported archives separately.

### Sync channel

| Endpoint | Behavior |
|---|---|
| `status` | Mirror path, configured repository, branch, remote directory, `hasToken`, `credentialSource`, `credentialLogin`, remote reachability and the last commit; read-only |
| `configure` | Save repository URL, branch, remote directory, token and commit identity; the response replaces the token with `hasToken` and `credentialSource`. An empty `branch` or `subdir` restores that field's default, and an empty author falls back to the Git identity of the machine |
| `push` | Export the full Mnemon Pack payload into the mirror, commit it and push the branch; requires `confirmed: true` |
| `preview` | Read the remote manifest and its SHA-256 inventory and report which components differ from local; read-only |
| `backups` | Walk the branch history newest first and name each commit by the Pack manifest it carries: commit, message, time, the machine that published it, the push time and the component summary. An optional `limit` bounds the page and `truncated` says the branch holds more; a commit whose manifest cannot be read is skipped; read-only |
| `diff` | Compare the local payload with the branch payload entry by entry: both sides' export time, entry count and machine, the entries only here, the entries only there, how many they share, `heldBack` for the entries the branch holds that this installation's own tombstones keep out, and the removals the branch recorded that this installation has not carried out yet; read-only |
| `pull` | Merge the remote payload through the same validation and importer Import ZIP uses; requires `confirmed: true` and accepts optional one-off `components` and `revive` parameters, the latter overruling this installation's recorded deletions so the entries they hid are written this time |
| `github-status` | Whether this Host mounts a credentials store, whether an account is signed in, whether that store is writable, the account login and scopes, and the pending device-flow code; read-only |
| `github-start` | Ask GitHub for a device code and return the code, the verification URL and the poll interval; requires `writeEnabled: true` |
| `github-poll` | Ask once whether the browser step finished, at the cadence GitHub asked for; on success it stores the grant; requires `writeEnabled: true` |
| `github-cancel` | Forget a pending device flow without touching the stored grant; requires `writeEnabled: true` |
| `github-signout` | Forget the stored grant; requires `writeEnabled: true` |
| `github-repositories` | List the repositories the signed-in account may push to, most recently updated first; read-only |
| `github-create` | Create one public or private repository under the signed-in account and read it back; requires `writeEnabled: true` |

The sync payload is always a full Mnemon Pack: a pack manifest's `scope` is either `full` or exactly one component, so a persistent component selection cannot be represented. Component filtering exists only as the optional `pull` parameter. A repository URL is the only configuration value without a default: a blank `branch`, `subdir`, `authorName` or `authorEmail` is answered with the default branch, the default directory, or the commit identity this machine's Git already carries. `configure`, `push`, `pull` and every `github-` endpoint that changes something require `writeEnabled: true` and otherwise answer the same read-only refusal pack import uses.

`config.authorName` / `authorEmail` report the saved choice, not the resolved commit identity. Both blank fields and the exact default pair `dsh-tingfeng sync` / `mnemon@localhost` defer to Git in the mirror; a custom pair's nonempty fields override Git, including inherited author/committer environment variables. Missing Git identity fields fall back to the placeholder. Reading or using this choice does not migrate the saved file.

Credentials and the network:

- Tokens never appear in a response or an error message. The channel resolves one credential per network operation, in this order: `MNEMON_SYNC_GIT_TOKEN`, the token stored in `state/sync-git.json` (mode `0600`), then the grant GitHub sign-in wrote into DSH's credentials store under the key `dsh-tingfeng/github`.
- `credentialSource` names the winner — `environment`, `token`, `github` or `none` — and `hasToken` is `true` for the first three, so a signed-in account needs no token field at all. A failure carries its kind as `details.reason`, so the page states it in its own language; `remote-auth` while a credential is available means the host rejected it.
- Git gets the token from a credential store that exists for one command, under the user name the repository address names, else `oauth2` for `gitee.com` and `x-access-token` for any other host. Git 2.26 and later are given that name on the command line, where it wins over every `credential.username` the machine configures, with `credential.useHttpPath` off and the address without a user name. An earlier Git gets the command it always got, unless `git config --get-urlmatch credential <address>`, read in the command's own environment, names a user for the address other than the store's, which then carries the store's name, or turns `credential.useHttpPath` on, which the command turns off.
- GitHub calls go through the ambient `fetch` first, the same seam the version check uses, so a launcher's proxy policy applies to them. When that request cannot connect at all, the channel retries it once through a proxy discovered from `HTTPS_PROXY`, `http_proxy` or `all_proxy` and, on Windows, from the system proxy settings, over a CONNECT tunnel built from Node's own modules; the proxy that answered is reused and a proxy that stops answering is dropped, so a machine that changes networks recovers without a restart.
- A failure reports GitHub's error code and the HTTP status, never the rest of a response body; a device code answer that cannot be used also names its content type and field names, without their values. GitHub answers form-encoded when the `accept: application/json` header does not reach it, for example when another plugin's `fetch` patch drops it, and the channel reads that answer the same way. A request that never reached GitHub reports the transport reason and, when no proxy was found, names `HTTPS_PROXY` as what to set.

How to connect a repository, what each sync does and what happens when one fails are described under [Git repository sync](../guides/operations.md#git-repository-sync).

### Review channel

| Endpoint | Behavior |
|---|---|
| `view` | The review ledger: its path, every proposal and the pending count; read-only |
| `opinion` | Append one opinion to a proposal; the author is `user` unless the caller asks for `agent` |
| `decide` | Accept or reject a pending proposal |
| `reopen` | Return a decided proposal to `pending` and clear the record of what ran, so the whole plan is a fresh decision |
| `reconcile` | Run one reconciliation over the merged local memory and stage the plan as a new pending entry. An optional `guidance` string states what the plan should accomplish, and the evidence then also carries what the sync branch holds and this installation does not, plus the opinions already recorded on pending proposals; requires `writeEnabled` |
| `apply` | Apply the operations of an accepted proposal, stopping at the first failure. An optional `operations` array of plan positions applies only those, so a reviewer can take part of a plan. Positions the entry already ran are skipped, and an entry with nothing left to run is refused rather than replayed; requires `writeEnabled` |

A reconciliation never writes memory by itself: the model returns a plan, the plan is recorded as a proposal, and only `apply` on an accepted proposal touches a Source. An entry records which plan positions ran in `appliedOperations`, so applying part of a plan is repeatable and the remainder is what a caller still sees offered. `view`, `opinion`, `decide` and `reopen` work on a read-only Host as well, because they only edit the ledger under `state/`. The ledger is not a Pack component, so no proposal ever syncs to another machine.

### Settings channel

`/dsh-tingfeng-settings` offers `get` and `mutate` for two namespaces: `mnemon` owns Host and storage settings, and `mnemon-ui` owns `turnBar` and `saveAction`, saved as `conversationInteraction`. Mutations carry settings revisions so concurrent edits are not overwritten. dsh-tingfeng's page under Plugins (`plugins.bundle.config`) reads and writes through this channel on loopback and remote pages alike. On loopback pages it also follows DSH's `ctx.configForms` revision of the `mnemon` entry and re-reads the channel when another page or a profile reload changes it.

### Memory composition channels

| Channel | Endpoint | Behavior |
|---|---|---|
| `/dsh-tingfeng-view` | `dashboard` | Installed components, the selected main strategy, the current conversation's View and turn activity, and whether components can be installed here |
| `/dsh-tingfeng-view` | `preview` | Validate a proposed composition against the current revision without saving it |
| `/dsh-tingfeng-view` | `inspect-plugin` | Read a component package's registry manifest: version, `dsh-tingfeng` peer range and whether this Profile has it |
| `/dsh-tingfeng-view-settings` | `apply` | Save a confirmed composition: main strategy, component switches and options |
| `/dsh-tingfeng-view-settings` | `install-plugin` | Install a confirmed package version into the current Profile with the DSH CLI |

`apply` stores the strategy and each component's options in the `mnemon-view` scope, saved as `memoryView`; DSH's plugin manager records the component switches in the profile patch. See [Configuration](./configuration.md).

## npm exports and extension service

Core publishes `ctx.mnemonMemory: MnemonMemoryService`; the actual service exposes only `installContributions`. Source/Strategy authors use `inject = ['mnemonMemory']` and `installMemory`, without receiving an engine, controller or registry. Public subpaths are defined by each package's `package.json#exports`; Sources may provide their own `./contracts` and optional `./client`.

| Entry | Responsibility |
|---|---|
| `dsh-tingfeng` | DSH Host and default Starter |
| `dsh-tingfeng/core` | Source-neutral `ctx.mnemonMemory` service, without Host/UI |
| `dsh-tingfeng/contracts` | JSON-safe manifests, facts, ViewSpec, View, Evidence and Receipt |
| `dsh-tingfeng/extension-sdk` | Source/Strategy definitions, lifecycle installation and validators |
| `dsh-tingfeng/testing` | Real Cordis composition fixture and built Client artifact loader |
| `dsh-tingfeng/client` | DSH workspace and Source-page SDK |
| `dsh-tingfeng-source-memory-spaces/provider-sdk` | Memory Spaces' own Provider child-module contract |
| `dsh-tingfeng-source-memory-spaces/testing` | Provider driver fixture |

Generic model tools and the named model tools execute only routes/offers present in the current View. Existing named tools preserve the default workflow. A named tool works on the Starter instance of its Source type, the Entry `mnemon-source-<type>` also when nested under an include, or on the only Source of that type. `mnemon_runtime_memory` writes to the Starter runtime Source when several runtime Sources offer `mutate`, and otherwise to the only one the View lets it write to. The View lists the offers of every other instance for the named model tools. Browser management uses `source-management-catalog`, `source-management-read`, `source-management-mutate` and optional `source-assistance`; instance identity, confirmation, revision and current authority are checked by the Host/Source. Internal RPC names are not the plugin SDK: use the scoped page client. See [Plugin development](../development/extensions.md).

## Internationalization

The main Sidebar workbench, the configuration page under Plugins, and conversation entries support Chinese and English and follow DSH locale live. Brand names, tool names, and configuration keys are not translated. `/mnemon` commands, model-tool cards, some Host errors, and compatibility metadata remain partially untranslated.
