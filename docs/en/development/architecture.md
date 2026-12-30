# Composable View Memory Architecture

[简体中文](../../zh-CN/development/architecture.md) | **English** | [Documentation](../README.md)

The system has three domain concepts: a **Source** owns memory and its operations; a **Strategy** proposes how available Sources participate; a **View** is the bounded context and interaction shape presented to the LLM for one scope and scenario. Runtime, Documents and Memory Spaces are the default composition, not Core's universal memory taxonomy.

## Ownership and assembly

```mermaid
flowchart TB
  Starter["dsh-tingfeng Starter · cordis.patch.yml"] --> Host["Host · ctx.mnemonMemory"]
  Starter --> Runtime["dsh-tingfeng-source-runtime"]
  Starter --> Docs["dsh-tingfeng-source-documents"]
  Starter --> Spaces["dsh-tingfeng-source-memory-spaces"]
  Starter --> Strategy["dsh-tingfeng-strategy-default-three-tier · Layered, the only bundled main strategy"]
  Spaces --> Providers["dsh-tingfeng-provider-mnemon-native · private child Fibers"]
```

Solid edges show Starter installation ownership, not business calls. DSH creates the top-level Entries/Fibers. Sources, Strategies and their contributions use the same `installMemory(ctx, ...)` SDK and Cordis-owned disposer. Core provides only `ctx.mnemonMemory`; it does not implement a Memory Spaces Fiber or publish `ctx.mnemonMemorySpace`.

Memory Spaces authors its **own** child Fibers and Provider protocol. Each configured Provider is an explicitly installed module; two Source instances can use the same child id without sharing their registry or credentials. No dependency scan or global Provider registry selects implementations.

Like a Spring Boot starter, the default distribution chooses dependencies and explicit defaults. It does not turn Source business code into Core. Users install only `dsh-tingfeng`; the repository holds the root package plus 6 plugin packages (7 packages in total, all versioned 3.0.0) that can be independently built, tested and published. The Starter installs every bundled package: one Layered strategy, three memory Sources and one local Mnemon Native Provider. 3.0 no longer ships the General strategy or enhancement plugins.

| Owner | Owns | Does not own |
|---|---|---|
| Core | Internal registration, contract validation, immutable Views, budgets, generations and leases | Provider drivers, Source data formats/storage decisions, pages, DSH lifecycle policy |
| SDK | Small contribution service, Source/Strategy author contracts, installation helpers and scoped test tools | Engine/registry constructors, installed records or generation handles |
| Source | Storage/remote authority, facts, projections, grants, query/mutation and optional management/Client | Other Sources' controllers or global strategy selection |
| Strategy | Pure deterministic `request + facts + owned-slot contributions → ViewSpec`; owns slot semantics | Raw data, credentials, drivers, side effects or new authority |
| Host | Scope, phase hooks, tool/RPC adapters, authentication, settings and supervised tasks | Source implementations or private registries |
| Starter | Package set, Entry ids and default configuration | A second loader or runtime |

`ctx.mnemonMemory` is a real restricted service object, not the engine cast to a narrower type. It exposes one registration primitive, used through `installMemory`; Host execution stays internal. Provider modules follow the same principle inside their own Source, with only a bound `host.install` capability. Public test fixtures exercise these protocols without handing out their private owners.

## Built-in storage scope

Storage layout is part of the root package's Host infrastructure. Since 3.0 storage is fixed at one global root: `dataDir` first, then `MNEMON_DATA_DIR`, defaulting to `.mnemon` under `os.homedir()`; legacy `storageScope` and `customPacks` keys are accepted for compatibility and ignored, with no per-workspace stores. Core carries the operation scope and enforces View authority; filesystem canonicalization and environment/home defaults stay in Host code, without a storage contribution API or a separate package.

The Host passes the resolved single root to each default Source. Sources continue to own their formats, transactions and Provider state; old user files under ``/.mnemon/workspaces` are never deleted. Session source filtering (`excludedWorkspaces`) remains; multiple Memory Spaces under the same Mnemon Native Provider keep full listing, activation, isolation, recall and merge behavior. Settings and read-only inventory use the same resolver.

Where the Host copies or counts a Source's files, as a Mnemon Pack (ZIP backup) and the storage inventory on the Status page do, it takes each Source's file names, locks and parsers from that Source's `./contracts`:

- Runtime: its directory, files and lock, and the USER.md/MEMORY.md projection and byte count its controller writes;
- Documents: its directory, index parser and lock;
- Memory Spaces: its store layout, registry parser and space counts. How two copies of a Mnemon store compare and merge ([#370](https://github.com/omdsh-dev/dsh-tingfeng/issues/370), [#391](https://github.com/omdsh-dev/dsh-tingfeng/issues/391)) lives behind its Node-only `./space-identity` entry.

Only the Pack's own checks of an incoming file stay in the Host: the entries of memories.json, a document's front matter and content hash, and a store's SQLite header. The Pack builds its entry names from the Sources' names, and a test pins them to the version 1 format.

## Default plugin combination

| Plugin | Memory authority | Default View contribution |
|---|---|---|
| `dsh-tingfeng-source-runtime` | Runtime JSON, USER/MEMORY projections, branch filtering, capacity | Exact working context, eager |
| `dsh-tingfeng-source-documents` | Managed Markdown, index, search, revision and archive | Bounded narrative cover and search route |
| `dsh-tingfeng-source-memory-spaces` | Space directory, bundled Mnemon Native Provider, capability/quality policy | Bounded durable-evidence cover and recall/related routes |
| `dsh-tingfeng-source-skills` | DSH skill folders under a hash fence, local versions and local skill-pack import/export | None: management-only; skills reach the model through DSH's own `skill` tool |
| `dsh-tingfeng-strategy-default-three-tier` | No memory storage | The Layered strategy: selects the three roles and allocates projection/routes/actions |

The only bundled Provider plugin package is `dsh-tingfeng-provider-mnemon-native`. A Provider runs *inside* Memory Spaces as its storage/retrieval driver, not as a new Core contribution; 3.0 no longer bundles Provider packages other than Mnemon Native or federates multiple Providers, but the Provider child-module interface remains and third-party Provider plugins can still be mounted via the `providers` configuration. A Git/Notion/health plugin should normally be a Source; an alternate way to combine them is a Strategy.

The unextended Layered strategy rejects duplicate roles rather than guessing by load order; 3.0 removed the General strategy, Light context, Active capture and Scoped composition enhancements, and `strategy-scoped` composition no longer exists. Core only enforces bounded contributions and the budget/authority contract.

## View data flow

```mermaid
flowchart LR
  Facts["Source facts"] --> Strategy["Strategy → ViewSpec"]
  Strategy --> Core["Core validation"]
  Core --> Project["Source projection + ReadGrant"]
  Project --> View["Immutable View"]
  View --> Wake["Wake → LLM"]
  View --> Route["Route / Action → owning Source"]
  Route --> Result["Evidence / Receipt"]
```

A View holds projection fragments, routes, action offers and Host-only ReadGrants. Only its bounded model-facing representation enters Wake; private grant payloads, controller handles and credentials do not. Route/action schemas accompany the offers. Evidence records provenance and consistency; it is not a new persistent memory store.

Strategy output is only a proposal. Core validates instance identity, manifest capabilities, allowed routes/actions and budgets. The Host checks current authority on execution. Source consistency is explicit: `exact-snapshot` for a captured document/runtime snapshot, or `namespace-pinned-live-read` for a Provider whose namespace can be pinned but remote contents remain live. The latter never promises historical database snapshots.

```mermaid
sequenceDiagram
  participant DSH
  participant Host
  participant Core
  participant Source
  participant LLM
  DSH->>Host: turn begins (scope, scenario)
  Host->>Core: acquire Serving generation, compose
  Core->>Source: facts, project after Strategy selection
  Source-->>Core: fragments + opaque ReadGrant
  Core-->>Host: immutable View
  Host->>LLM: own plugin message: bounded Wake + routes/actions
  LLM->>Host: selected route/action + input
  Host->>Core: scope, authority and budget checks
  Core->>Source: query / mutate
  Source-->>LLM: bounded Evidence / committed Receipt via Host
  DSH->>Host: turn ends
  Host->>Core: release lease, drain retired generation
```

## Lifecycle and failures

Host `MemoryExecutions` pairs each Core turn with its runtime binding. Agent lifecycles and background coordinators use the same owner: concurrent maintenance shares one View, and a foreground handoff waits for child/tool cleanup before resolving the current runtime. The lifecycle decides whether to cancel a cancelled background maintenance task; the owner does not cancel unrelated authorized writes or grant new authority.

Candidate composition is validated before publication. A rejected additional candidate does not silently replace the Serving generation. Explicit removal of a required contribution retires that generation and prevents new turns from acquiring it. Existing turns and in-flight operations retain leases until they finish; then the old Source runtime and private resources drain.

Each turn pins one immutable View. Writes yield receipts; later turns see new revisions. Concurrent root/child work cannot substitute another turn's grant. A Source/Provider failure remains scoped and observable; partial, failed, cancelled and committed results are not conflated. Disabling participation does not delete data.

Prompt assembly prepares the View early for trusted Strategy instructions. The accepted Agent pre-step also ensures that its own durable turn has a View, so a prompt interceptor or late lifecycle registration cannot leave memory tools without their turn pin. The existing Wake delivers available tool names and exact Route/Action ids; a child that recovers a missing pin receives that Wake too. Rejected or cancelled steps release the pin, and a composition unavailable for this turn remains unavailable until the next turn.

A child captures its delegated View and generation at dispatch, retaining both until disposal even if the parent completes or the Serving generation changes. Each child execution has its own turn identity and retrieval budget; it never falls back to the parent's latest View. Wake is appended after shared context as a `dsh-tingfeng` plugin message, without reinjecting or interpolating other plugins' context.

## WebUI and management

Default Sources own their bilingual copy and layout assets under `presentation/`. Their Clients load those assets themselves; the Starter also composes them through public package paths to retain the existing optional page-kit exports. The workbench owns navigation, containers and theme, not Source-specific selectors. This is default-product presentation, not a Core requirement or a new UI framework.

Each Source owns its optional `./client` DSH module, pages, management operations and tests. It registers through the public Source-page SDK into the workspace's `mnemon.source.page` Slot. DSH still owns Client lifecycle and React rendering.

A component's own settings follow the same rule on its page under Plugins: it registers them from its `./client` into the `mnemon.component.settings` region, as Memory Spaces does with its Providers and embedding. Where they need dsh-tingfeng's configuration or Host operations, the page lends the settings under that component's key a scoped `host`, not the settings service or the transport. dsh-tingfeng also keeps Memory Spaces' settings as a fallback, which draws the page whenever Memory Spaces' own client registers none (while it is off, while its client loads, if that client fails, and beside a version that predates its own settings) and which its own registration replaces; see [Extension development](./extensions.md#a-components-own-settings-and-status-card).

The Host supplies a scoped management client and sanitized instance metadata, not raw RPC/Host Context or an LLM grant. Reads and confirmed revision-fenced mutations address one Source. Default workflow assistance lives in Host coordination and uses those same public operations. Skill management works the same way: the Host reads and writes skill files and versions through the Skills Source's revision-fenced public operations; the Source never calls a model. 3.0 removed skill self-evolution reviews, backtest drafts and the skill market, keeping local skill management and pre-install checks.

One shared workspace has two mutually exclusive DSH placements. Sidebar contributes the matching `mnemon` entry to the public `sidebar.panellist` and `main` slots of the [supported DSH releases](../reference/compatibility.md). DSH owns the button, icon size, label, selected state and main-panel navigation. The `shell.overlay` registration retains Source child-render authority and portals the workspace into a persistent native main seat, preserving page state across panel switches and the independent Better Sidebar seat. Replacement layouts without the native panel contracts retain the existing launcher and overlay fallback. Sidebar opens without a conversation, keeps its own workspace selection, coordinates with Taskboard/SSH and returns through `layout.selectPanel(null)`. The conversation tab (`builtin`) uses `conversation.view` and the same global storage root for reads, writes and tasks, with no independent workspace picker. Both placements render the same Source-owned child Slots. No separate React root, fallback page registry or cloned business page exists.

## Security boundaries

These are the boundaries the Host keeps around processes, files, the WebUI and the task Agents. They are not a secret scanner; the [operations guide](../guides/operations.md#security-boundaries) says what that means for the data you store, and [SECURITY.md](../../../SECURITY.md) how to report a vulnerability.

### Process

- CLI uses `spawn(command, args, { shell: false })`.
- stdout + stderr are capped at 2 MiB per call. Mnemon Native reads a whole Memory Space for its contents list, its graph and the exact-content check before runtime memory archives entries; those reads grow with the Store and are capped at 128 MiB.
- A call that fails says why: only a failed launch suggests installing Mnemon or setting `mnemon.cliPath`, while a timeout, a cancellation and an output over the cap each name themselves.
- Calls use `timeoutMs` and AbortSignal; cancellation sends `SIGTERM`, then `SIGKILL` after 1.5 seconds.
- One Runner serializes calls; separate DSH processes still rely on Mnemon / SQLite concurrency.

### Files

- Runtime, Documents, and Pack operations use in-process queues or component locks.
- Lock wait defaults to 5 seconds; stale threshold is 30 seconds.
- Writes use temporary files, staging, and rename.
- Runtime revisions block stale compaction; Document revisions block movement of updated originals.
- `sourcePaths` cannot escape the initiating workspace or point into managed Documents.

### Web and model

- DSH owns authentication or pairing for remote RPCs and streams. Mnemon's API Gateway projection additionally requires `remoteAccess: trusted-host` for management; local loopback clients and DSH desktop windows (`dsh-app://app/`) use their own channels.
- Provider catalogs and management responses are redacted; the UI receives configured field names, never saved credential values.
- The WebUI follows the Host's writable settings snapshot instead of inferring capability from transport locality; an unavailable settings channel renders an explicit diagnostic rather than an empty page.
- The WebUI neither reads SQLite, starts processes, calls remote providers, nor supplies arbitrary update commands; provider network access remains inside the Host.
- Workers use persona, tool allowlists, and `maxDepth: 1`. A stable result tool accepts only the current child's revocable request ID and validates each operation's result schema.
- Save to memory, memory-tool writes and `/mnemon` writes are mechanical direct writes with no LLM writer; content is stored verbatim, still fenced by `writeEnabled`, length limits, the idempotent replay map and space permission checks. Manual memory reconciliation and space metadata maintenance remain user-approved buttons and run only within their scoped task permissions.
- Queries, candidates, Document bodies, and historical memory are treated as untrusted data.

## Compatibility and future evolution

The default Starter retains storage selection, persisted formats, named tools and user workflows. `displayMode` selects `sidebar` (default) or `builtin`; the Host accepts legacy `buildin` and saves the canonical spelling through DSH's revision-fenced settings writer when writable. This changes one preference, not memory data or Core/Source contracts. Other configuration keys retain their meaning. This does **not** preserve private controllers, old `kernel/layers/provider-sdk` root exports or historical wrapper packages. The current public entry list is in [Extension development](./extensions.md).

The RSI seam is deliberately small: create a candidate Source/Strategy artifact, test/replay it with fixed facts and requests, review its requested authority, then install/select it normally. Generations support verified replacement and drain; they are not an autonomous code-execution or promotion service. Cordis ownership/isolation is not a security sandbox. High-risk external actions require a separate authority boundary and are not authorized merely by being called “memory”.
