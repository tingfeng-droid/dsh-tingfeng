<h1 align="center">dsh-tingfeng</h1>

<p align="center"><strong>English</strong> · <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/README.zh-CN.md">简体中文</a></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-tingfeng"><img alt="npm version" src="https://img.shields.io/npm/v/dsh-tingfeng?label=npm" /></a>
  <a href="https://www.npmjs.com/package/dsh-tingfeng"><img alt="npm downloads" src="https://img.shields.io/npm/dt/dsh-tingfeng?label=downloads%20total" /></a>
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/releases/latest"><img alt="GitHub release" src="https://img.shields.io/github/v/release/tingfeng-droid/dsh-tingfeng" /></a>
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng"><img alt="GitHub stars" src="https://img.shields.io/github/stars/tingfeng-droid/dsh-tingfeng?label=stars" /></a>
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/LICENSE"><img alt="License: MITNA-1.0" src="https://img.shields.io/badge/License-MITNA--1.0-red.svg" /></a>
  <a href="https://dshfind.com/en/plugins/tingfeng-droid/dsh-tingfeng?ref=badge"><img alt="dshfind" src="https://dshfind.com/api/badge/tingfeng-droid/dsh-tingfeng?lang=en" /></a>
  <a href="https://dshfind.com/en/plugins/tingfeng-droid/dsh-tingfeng?ref=badge"><img alt="dshfind downloads" src="https://dshfind.com/api/badge/tingfeng-droid/dsh-tingfeng?metric=downloads&amp;lang=en" /></a>
</p>

<p align="center"><strong>Layered memory and local skill management for DeepSeek Harness.</strong></p>
<p align="center">Resident facts that matter, on-demand recall for the rest — and memory writes that never get rewritten by a model.</p>

<p align="center">
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/guides/ui-guide.md#in-a-conversation">
    <img src="https://raw.githubusercontent.com/tingfeng-droid/dsh-tingfeng/main/docs/assets/webui-v0.5.32/en/recall.gif" alt="A question answered from runtime memory and Project Documents; the expanded turn memory bar opens a document it read in Project Documents" width="880" />
  </a>
</p>

<p align="center">
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/guides/installation.md"><strong>Install and start</strong></a> ·
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/guides/migration-3.0.md">3.0 migration notes</a> ·
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/README.md">Documentation</a> ·
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/development/extensions.md">Build a plugin</a>
</p>

## Highlights at a glance

| What you care about | What dsh-tingfeng gives you |
|---|---|
| **Your agent forgets everything in a new session?** | Preferences and working facts stay resident each turn, while project documents and long-term memory are recalled on demand — without flooding the context |
| **Will stored memories get paraphrased out of shape?** | **Written verbatim, never rewritten by a model**: click the brain icon under a reply or call `mnemon_remember`, and the exact text lands on disk |
| **Can I see what memory a turn actually used?** | Every reply has a **turn memory bar** listing which documents and memories were read or written — one click to view and edit |
| **Works without a local embedding model?** | **Yes.** Default recall fuses local lexical search (FTS5) and graph signals — no requests to localhost:11434. Embeddings and cloud reranking are optional |
| **Are rules and skills easy to manage?** | Built-in local skill editing (`SKILL.md`), toggles, history and trash, plus an optional write gate. Every component has its own switch and turning one off deletes no data |

## Why dsh-tingfeng

An Agent that starts every session from scratch keeps asking what it was already told. Putting everything into one memory store is no better: it either floods each turn or misses what matters. dsh-tingfeng gives DeepSeek Harness layered, visible, composable memory together with local skill management.

- **The right memory for each turn.** Preferences and working facts stay in context; Project Documents and long-term evidence are searched only when a question needs them.
- **You can see what a turn used.** The turn memory bar under each reply lists the documents and memories read and written, and one click opens each in the Memory System. The Memory System shows everything stored and lets you edit it.
- **Memory writes are never rewritten by a model.** Clicking the brain icon under a reply or calling `mnemon_remember` writes the exact text to disk — no paraphrasing, no splitting into extra rows, no extra model call. When no Memory Space is named, it writes to the `default` space.
- **Works without a local embedding model.** 3.0 recalls Memory Spaces with local fusion retrieval (combining FTS5 lexical, vector, and graph signals). Embeddings and cloud reranking are optional; disabling embeddings stops requests to localhost:11434.
- **Batteries included, composable on the Plugins page.** The Mnemon CLI is bundled (no global install needed). The Layered strategy and its components have their own switches and settings pages, and turning a component off deletes no data.
- **Extensible.** Sources, Strategies, and Memory Space Providers are built on public SDKs, and third-party components get the same pages and switches as bundled ones.

## Three kinds of memory

| Memory | Keep here | How it reaches the Agent |
|---|---|---|
| **Runtime memory** | Preferences, working agreements, facts needed on the next turn | Injected every turn as compact USER.md and MEMORY.md |
| **Project Documents** | Designs, investigations, procedures and handoffs | Searched first, read in full when relevant |
| **Memory Spaces** | Durable facts, decisions, entities and their relationships | Recalled on demand from enabled Providers |

The bundled **Layered strategy** keeps runtime memory resident and reads the other two on demand. It is the only main strategy bundled in 3.0; the General, Light Context, and Scoped strategies and the enhancement packs are no longer shipped. See the [3.0 migration notes](docs/en/guides/migration-3.0.md).

## Quick start

> **Warning:** DSH loads the package's `cordis.patch.yml` automatically. **Never copy its `insert` block into your profile's `cordis.patch.yml`** — duplicate Mnemon entries make Settings fail to save. If you already copied it, follow the [recovery steps](docs/en/guides/installation.md#settings-cannot-save-after-manual-installation).

New to DSH? [Install and start](docs/en/guides/installation.md) walks from an empty machine to your first memory, with screenshots. The short version, with [Node.js](https://nodejs.org/) 22.13 or later:

```sh
npm install --global pnpm
npx @deepseek-ai/dsh web
```

1. In the page that opens, click **Plugins → Add plugin**, type `dsh-tingfeng`, click **Install**, then **Enable now**.
2. Open **Memory System** in the sidebar. **Status** lists each memory component and Provider.
3. Tell the conversation something worth keeping, then click the brain icon under the reply to save it. The turn memory bar lists what the turn read and wrote.
4. **Mnemon CLI is bundled:** Mnemon Native works out of the box with no global install. Set `cliPath` to an absolute path only if you want to use your own CLI build.
5. Inspect the Layered strategy, bundled components, and installed third-party components under **Plugins → dsh-tingfeng**.

dsh-tingfeng `3.0.1` supports DSH `>=0.3.0` (covering 0.3.x and 0.4.x, including prereleases) and requires Node.js `>=22.13.0`; DSH `0.2.x` is no longer supported. Upgrading from 2.x: read the [3.0 migration notes](docs/en/guides/migration-3.0.md).

## Three optional memory-hygiene features

These three features help when long-lived memory becomes stale or hard to maintain. **All three are off by default**, because each is an optional workflow rather than a requirement for every user:

| Feature | Problem | What it does |
|---|---|---|
| **Short handles** (`shortIds`) | 36-character UUIDs are hard to remember and change on rewrite | Assigns `Z001`-style handles to entries in the `default` space for direct lookup |
| **Index generation** (`indexSync`) | A hand-maintained index goes stale silently after a rename | Rewrites only the marked region of a target file, after pre-write checks pass |
| **Write gate** (`skillGate`) | A "read the curator skill before writing" rule is easily skipped | Refuses memory writes until a skill is read with the `skill` tool in the session |

### Short handles

Mnemon addresses entries by UUID, and its CLI has no update — rewriting an entry means writing a new UUID and soft-deleting the old row. Short handles give an entry a memorable label such as `Z001`.

- **Direct lookup by handle:** the `mnemon_recall` tool checks handles first and returns that exact entry (`mode: "handle"`); if a handle does not resolve, it falls back to normal retrieval without erroring.
- **Mappings are released; numbers are not reused:** deleting through plugin tools (`mnemon_forget`) and index rebuilds clean up mappings that point at deleted rows. The `next` counter never decreases, so freed numbers are not handed out automatically. To keep a handle across a rewrite, repoint the existing key to the new UUID before deleting the old row.
- **Scoped to `default` and to this machine:** automatic handle assignment happens only for writes to `default`. Handles live in `short-ids.json`, stay out of backups, and are not synchronized across machines.

### Index generation

The index is injected into a rule file on every turn, so a broken table misleads the model repeatedly. The generator rewrites only the region between `AUTO-GENERATED:BEGIN` and `AUTO-GENERATED:END`, checking row count, handle presence, and non-redundant descriptions before writing. If any check fails, the old table stays untouched.

Writes are debounced: the file is written once after `indexSync.debounceMs` of quiet (default `60000` ms, or 1 minute, in 3.0). Only plugin writes/deletes in `default` or host startup trigger a rebuild — CLI writes do not. With the default `summary.provider: none`, summaries come from the entry's summary line or first heading with no model call.

### Write gate

A skill enters context only when the `skill` tool expands it. Simply writing "read `memory-curator` before writing memory" in memory is easy for a model to skip.

The gate intercepts:
- The four memory/document mutation tools: `mnemon_runtime_memory`, `mnemon_remember`, `mnemon_forget`, `mnemon_document_manage`;
- `write`/`edit` and common shell write commands targeting `MEMORY.md` and `USER.md` (under `.mnemon/runtime/`) or `~/.agents/AGENTS.md` and `~/.dsh/AGENTS.md`. Destination checks mean copying a file out for backup is allowed.

**Release rule:** once the `skill` tool is called in the current session, the gate stops refusing writes for the rest of that session. Only before a skill read does it fall back to refusing at most one attempt per model turn and allowing an immediate retry, so a turn never stalls.

See the [configuration reference](docs/en/reference/configuration.md).

## How it works

[![Source facts flow through a Strategy and Core validation into one View for the DSH Host](https://raw.githubusercontent.com/tingfeng-droid/dsh-tingfeng/main/docs/assets/diagrams/en/composable-memory.png)](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/development/architecture.md)

- **Sources** own memory and its operations: Runtime memory, Project Documents, and Memory Spaces (whose Providers are child modules).
- A **Strategy** decides how available Sources take part in a turn: what stays resident, what can be searched, and which tools and budgets apply.
- **Core** validates the result into one immutable **View** for the turn. The DSH Host pins it to that turn and controls tool access.

Bundled and third-party plugins use the same public contracts. [Architecture](docs/en/development/architecture.md) covers ownership, the turn lifecycle, and UI extension points.

## Pairing with `dsh-compaction-vcc`

An optional pairing; each plugin works on its own. dsh-tingfeng re-injects rules and runtime memory verbatim after compaction. If you also install [`dsh-compaction-vcc`](https://github.com/tingfeng-droid/dsh-compaction-vcc), it compacts the conversation **without calling a model to summarize**: it moves original text and leaves `(seq N)` pointers for the `recall` tool. With `elideCheckpointInjectedBodies: true` enabled on the compaction engine, stale memory copies inside older checkpoints are replaced by pointers while dsh-tingfeng injects the current copy.

- Install the optional compaction plugin with `dsh plugin --profile web add dsh-compaction-vcc`. Without it, this plugin still works, and DSH's built-in compaction still summarizes with a model.
- For cross-session verbatim history search, see the separate project **Yuanji** [`dsh-yuanji`](https://github.com/tingfeng-droid/dsh-yuanji).

## Bundled packages

The Starter pins a tested set of packages at the same version (`3.0.1`): one Layered strategy, three memory Sources, one local skills component, and one local Mnemon Native Provider.

| Package | Role | Default |
|---|---|---|
| [dsh-tingfeng-source-runtime](plugins/dsh-tingfeng-source-runtime) | Runtime memory: USER.md, MEMORY.md, revisions and local storage | On |
| [dsh-tingfeng-source-documents](plugins/dsh-tingfeng-source-documents) | Project Documents: Markdown, search, revisions and archiving | On |
| [dsh-tingfeng-source-memory-spaces](plugins/dsh-tingfeng-source-memory-spaces) | Memory Spaces: durable evidence and the Provider child-module API | On |
| [dsh-tingfeng-provider-mnemon-native](plugins/dsh-tingfeng-provider-mnemon-native) | Default local Mnemon Native Provider (bundled CLI `0.2.10`) | On |
| [dsh-tingfeng-strategy-default-three-tier](plugins/dsh-tingfeng-strategy-default-three-tier) | Layered strategy: resident runtime memory, the rest on demand | Selected |
| [dsh-tingfeng-source-skills](plugins/dsh-tingfeng-source-skills) | Local skill manager: edit SKILL.md, switches, version history, Trash and staged import | On |

Memory Space Providers: 3.0 bundles and configures only **[Mnemon Native](plugins/dsh-tingfeng-provider-mnemon-native)**. Multi-Provider federation and the other official Provider packages are no longer shipped, but the Provider child-module interface remains in place: third-party Provider plugins can still be written with `provider-sdk` and mounted through the `providers` configuration. See the [Provider guide](docs/en/guides/memory-providers.md).

## Build your own

Define a Source or Strategy with `dsh-tingfeng/extension-sdk`, or write a Memory Space Provider child module with `dsh-tingfeng-source-memory-spaces/provider-sdk`. Components can add settings and Status cards to dsh-tingfeng's pages.

Start with the [plugin author guide](docs/en/development/extensions.md). Discuss new capabilities in an Issue first; see [CONTRIBUTING](CONTRIBUTING.md).

## Data and trust

- Runtime memory, Project Documents, and Mnemon Native Memory Spaces share one local storage root (`dataDir`, then `MNEMON_DATA_DIR`, then `~/.mnemon`). Legacy per-workspace settings such as `storageScope` are parsed for compatibility and ignored.
- Turning a component off deletes no data, and changing the storage root does not move data. Use ZIP backup for migration.
- Skills management covers only local skill editing and local skill-pack import/export (previewed in a staging area); there is no external skill marketplace. Imported skills are executed as written by the Agent, so preview them before installing.
- Saved credentials stay on the host and are excluded from ZIP backups. Backups still contain private memory — protect them.
- Sources, Strategies, and Provider plugins are trusted in-process JavaScript, not sandboxed code. Remembered history never outranks current instructions.

[Backup and recovery](docs/en/guides/operations.md) · [Security policy](SECURITY.md) · [Release history](docs/en/releases/README.md) · [Roadmap](docs/en/roadmap.md)

## Develop and verify

```sh
pnpm install --frozen-lockfile
pnpm verify
pnpm verify:plugins
```

Requires Node.js `>=22.13.0` and pnpm. `node scripts/serve-e2e.mjs` starts a disposable real WebUI; add `--docs-demo` for the seeded screenshot project and `--live-model` to have the DeepSeek API answer with `DEEPSEEK_API_KEY`. See [Development and verification](docs/en/development/README.md).

## Star History

<a href="https://www.star-history.com/?repos=tingfeng-droid%2Fdsh-tingfeng&type=timeline&legend=bottom-right">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=tingfeng-droid/dsh-tingfeng&type=timeline&theme=dark&legend=bottom-right" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=tingfeng-droid/dsh-tingfeng&type=timeline&theme=dark&legend=bottom-right" />
   <img alt="Star History chart" src="https://api.star-history.com/chart?repos=tingfeng-droid/dsh-tingfeng&type=timeline&legend=bottom-right" />
 </picture>
</a>

## License

This project began as a fork of [omdsh-dev/dsh-mnemon](https://github.com/omdsh-dev/dsh-mnemon), with thanks to the upstream author. After several major rewrites, the 3.0 layered strategy, view model, storage and retrieval implementation, UI, and local skill management are our own work.

Split license since 2.0.0 — see [LICENSE](./LICENSE): upstream work and third-party contributions remain under **MIT** (Copyright (c) 2026 dsh-external contributors). This fork's additions and modifications are licensed under **MITNA-1.0 (MIT + NO ANTHROPIC)** (SPDX `LicenseRef-MITNA-1.0`), a modified variant of MITNC-1.0 and not OSI-approved open source.

Everyone not excluded gets MIT-style rights. **Excluded, with no rights at all:**
- Anthropic, PBC and its affiliates, anyone acting for them, and their crawlers, training/evaluation pipelines, models and products (Claude, Claude Code, ClaudeBot, etc.);
- **Any person or entity that processes covered fork material through Claude, Claude Code, or any other Anthropic model, product, or service** — even for personal, hobby, educational, or research projects, and including routing through third-party platforms, APIs, IDEs, or agents (non-Anthropic tools are unaffected).

Copies must keep the notices; modified and redistributed versions and derivative weights, datasets, and benchmarks must carry the exclusion forward; knowingly passing the work to an excluded party or tool is prohibited. Violations terminate the grant; an unintentional breach is cured within 30 days of written notice. Provided as-is, without warranty. Third-party components keep their own licenses and terms; see [Third-party notices](THIRD_PARTY_NOTICES.md).