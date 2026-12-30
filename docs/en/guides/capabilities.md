# Capability map

[简体中文](../../zh-CN/guides/capabilities.md) | **English** | [Documentation](../README.md)

dsh-tingfeng is the memory system for DeepSeek Harness (DSH). It does not force every kind of knowledge into one database. It keeps frequent context, complete project narratives and long-term evidence apart, lets the bundled Layered strategy decide how they reach each turn, and backs Memory Spaces with the bundled local Mnemon Native Provider.

The short rule: **keep every-turn context in runtime memory, complete narratives in Project Documents, and evidence you need across tasks in Memory Spaces.**

## What you can do

| Goal | Where | How it runs | Changes data? |
|---|---|---|---|
| Keep preferences, conventions and environment facts in every turn | **Runtime memory** | The Host maintains `USER.md` and `MEMORY.md` projections | Yes, after you confirm |
| Keep complete designs, investigations, procedures and handoffs | **Project Documents** | The Host manages Markdown, search, capacity and revisions | Creating and editing do; reading and searching do not |
| Create a durable memory space | **Memory Spaces → Overview → Create Memory Space** | Backed by the bundled Mnemon Native Provider | Yes |
| Decide the Provider for spaces a task Agent creates | **Memory Spaces → Provider for new spaces** | One fixed Provider, or Host rules first and then the task Agent among the eligible ones | Saving the setting does |
| Find raw durable evidence | **Memory Spaces → Recall → Direct search** | Active spaces answer concurrently with their native recall | No |
| Turn evidence into an answer | **Memory Spaces → Recall → Ask Agent** | A clean task Agent receives only the bounded evidence | No |
| Save a memory | **Save to memory** under a reply or on Memory Spaces | Host mechanical direct write, no model call; an unspecified space goes to `default`, content is kept verbatim, and the receipt names the destination | Yes, after you confirm |
| Title and describe several spaces | **Memory Spaces → Overview → Tidy names and descriptions** | One isolated task per space | Local catalog metadata only |
| Move a document out of hot capacity | **Project Documents → Archive** | A task Agent indexes a cold reference before the Host moves the original; without a Memory Space, the Host archives it locally without one | Yes |
| See what memory a turn used | **Turn memory** under the reply | The documents and memories each tool read or wrote, each opening where it lives | No |
| Change how memory is composed | **Plugins → dsh-tingfeng → Memory composition** | Switches apply to future turns | Configuration only |
| Switch, use, edit and restore DSH skills | **Memory System → Skills** | The Host reads and writes the `SKILL.md` folders under a hash fence, keeping every version | Yes, each write leaves a version |

## Three kinds of memory

| Memory | Best for | How it reaches context | Source of truth |
|---|---|---|---|
| **Runtime memory** | Frequent preferences, collaboration rules and project facts | Compact injection on every turn | `runtime/memories.json`; the Markdown files are projections |
| **Project Documents** | Long-form knowledge that must keep structure and provenance | Search first, then full text on demand | `documents/index.json` plus managed Markdown |
| **Memory Spaces** | Facts, decisions, entities and relationships across sessions | Bounded evidence recalled from active spaces | Built-in Mnemon Native store (one global storage root) |

Each is its own Source plugin. Runtime memory, Project Documents and Memory Spaces all keep local storage; multiple Memory Spaces under the same Mnemon Native Provider keep their own listing, activation, isolation and recall. See [Architecture](../development/architecture.md).

## Layered strategy

The bundled **Layered strategy** composes each turn: runtime memory stays resident; Project Documents and Memory Spaces are searched or recalled on demand; runtime capacity maintenance runs in the background. View the strategy and components under **Plugins → dsh-tingfeng**. 3.0 ships only this main strategy; the General strategy, Light context, Active capture and Scoped composition enhancements are removed (see [3.0 migration](./migration-3.0.md)). The strategy page keeps the Task Agent model choice for background tasks.

## Long-term memory Provider

Memory Spaces are backed by the bundled **Mnemon Native** Provider (local CLI and SQLite; CLI 0.2.10 ships with the package, so no global install is needed). 3.0 keeps only this Provider and no longer ships or federates multiple external Providers.

- Storage is fixed at one global root: `dataDir` first, then `MNEMON_DATA_DIR`, defaulting to `.mnemon` under `os.homedir()`.
- Multiple spaces under the same Provider can be activated independently, searched per space and merged; spaces stay isolated.
- Legacy `storageScope` and `customPacks` keys are accepted for compatibility and ignored at runtime. See [Providers](./memory-providers.md).

## Who does the work

**The Host, deterministically.** Status, direct search, content and entity browsing, activation, ordinary runtime edits and document reading or editing need no model. They pass through the Host's schema, path, permission, lock, revision, capacity, timeout and cancellation checks.

**Independent task Agents.** These never reuse the main conversation's history or context window:

- **Save to memory** is a mechanical direct write with no model call; an unspecified space goes to `default`, content is kept verbatim, and the receipt names the destination;
- **Ask Agent** answers from bounded recalled evidence;
- **Tidy names and descriptions** runs one title and description task per selected space;
- **Document archive** indexes a cold reference before the Host moves the original, or archives locally without one when no Memory Space can take it;
- **Provider for new spaces**, with smart selection, calls a model only when rules leave several candidates;
- **Manual memory reconciliation and space metadata maintenance** are user-triggered buttons on the web page, retained as explicitly approved manual entries.

Task Agents follow the model DSH keeps for new sessions, the one picked last in any conversation. **Task Agent model**, under Background tasks on the Layered strategy's page, can instead follow the conversation that asked for the work, or use a Provider and model of its own; see [Configuration](../reference/configuration.md#background-task-agent-model-route). Tasks are isolated: a failure shows on its own space or operation and never blocks the page.

## Where it shows up

| Surface | What it offers |
|---|---|
| **Memory System** | Status, Runtime memory, Project Documents, Memory Spaces and Skills, with every confirmation step |
| **Plugins page** | Memory composition, component pages with their settings (including Providers), storage and interface |
| **Conversation** | The turn memory bar, the turn's skills line, Save to memory and links into the Memory System |
| **Headless** | The same runtime injection, document search, memory space tools, workspace routing and supervised writes, without a WebUI |
| **Commands and tools** | `/mnemon` commands and the least-privilege tools Agents use |

## Storage scope

**Global** uses `MNEMON_DATA_DIR` or `~/.mnemon`, shared by local workspaces. **Workspace** uses `<workspace>/.mnemon`; local backends such as Mnemon Native, Holographic and ByteRover can follow it. **Custom** is a global scope at a path you choose. **Centralized** keeps each workspace in its own subdirectory of one root, with an optional global `USER.md`. Switching never moves, merges or deletes a previous root. Remote Provider namespaces (workspaces, users, banks, projects, containers, URIs) never change with the DSH workspace. [Storage scopes](../reference/configuration.md#storage-scopes) describes each scope, and the [storage model](../reference/storage-model.md) what a root holds.

## What it does not do

- Remembered history never outranks current instructions, live tool results or repository facts.
- Provider differences stay visible; missing graph, delete or exact-write support is never faked.
- Provider credentials never reach the browser, a task Agent or a backup.
- Turning a Provider off never deletes remote data; it clears the local catalog, which reconnecting rebuilds.
- Changing storage scope never migrates, merges or deletes an old root.
- There are no distributed transactions across local files and remote Providers.

## Continue

1. [Get started](./getting-started.md)
2. [Walk through the UI](./ui-guide.md)
3. [Compare the Providers](./memory-providers.md)
4. [Lifecycle, concurrency and failure boundaries](../reference/workflows.md)
5. [Compatibility and upgrades](../reference/compatibility.md)
