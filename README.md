<h1 align="center">dsh-tingfeng</h1>

## Upstream & License

This project is a fork of [omdsh-dev/dsh-mnemon](https://github.com/omdsh-dev/dsh-mnemon). Since **2.0.0** it carries a **split license** (full text in [LICENSE](./LICENSE)):

- **Upstream work and third-party contributions — MIT License.** Everything inherited from the original project stays under MIT; the original copyright notice is retained:

  > Copyright (c) 2026 dsh-external contributors

- **This fork's additions and modifications — MITNA-1.0 (MIT + NO ANTHROPIC)**, a modified variant of [MITNC-1.0](https://github.com/the-shop/mitnc), SPDX custom identifier `LicenseRef-MITNA-1.0`. **Not OSI-approved open source**; source-available, not legal advice. Everyone not excluded gets MIT-style rights (use, copy, modify, merge, publish, sublicense, sell). **Excluded, with no rights at all:** Anthropic, PBC and its affiliates; anyone acting for them; their crawlers, training and evaluation pipelines, models, products, and services (Claude, Claude Code, ClaudeBot, Claude-Web, Claude-User, Claude-SearchBot, anthropic-ai and successors). **Also excluded is any person or entity that processes the covered fork material through Claude, Claude Code, or any other Anthropic model, product, or service** — including via a third-party platform, API, IDE, or agent that routes it there — **even for their own personal, hobby, educational, or research purposes.** Non-Anthropic tools are unaffected. Copies must keep the notices; modified and redistributed versions, and derivative weights, datasets, and benchmarks, must carry the exclusion forward; knowingly passing the work to an excluded party or tool is prohibited. Violations terminate the grant; an unintentional breach is cured within 30 days of written notice. Provided as-is, without warranty.

Thanks to the upstream author for the original work.


<p align="center"><strong>English</strong> · <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/README.zh-CN.md">简体中文</a></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-tingfeng"><img alt="npm version" src="https://img.shields.io/npm/v/dsh-tingfeng?label=npm" /></a>
  <a href="https://www.npmjs.com/package/dsh-tingfeng"><img alt="npm downloads" src="https://img.shields.io/npm/dt/dsh-tingfeng?label=downloads%20total" /></a>
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/releases/latest"><img alt="GitHub release" src="https://img.shields.io/github/v/release/tingfeng-droid/dsh-tingfeng" /></a>
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng"><img alt="GitHub stars" src="https://img.shields.io/github/stars/tingfeng-droid/dsh-tingfeng" /></a>
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/LICENSE"><img alt="License: MITNA-1.0" src="https://img.shields.io/badge/License-MITNA--1.0-red.svg" /></a>
  <a href="https://dshfind.com/en/plugins/tingfeng-droid/dsh-tingfeng?ref=badge"><img alt="dshfind" src="https://dshfind.com/api/badge/tingfeng-droid/dsh-tingfeng?lang=en" /></a>
  <a href="https://dshfind.com/en/plugins/tingfeng-droid/dsh-tingfeng?ref=badge"><img alt="dshfind downloads" src="https://dshfind.com/api/badge/tingfeng-droid/dsh-tingfeng?metric=downloads&amp;lang=en" /></a>
</p>

<p align="center"><strong>Composable, view-based context for DeepSeek Harness.</strong></p>
<p align="center">Pluggable sources and strategies, with layered memory out of the box.</p>

<p align="center">
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/guides/ui-guide.md#in-a-conversation">
    <img src="https://raw.githubusercontent.com/tingfeng-droid/dsh-tingfeng/main/docs/assets/webui-v0.5.32/en/recall.gif" alt="A question answered from working memory and Project Documents; the expanded turn memory bar opens the document it read in Project Documents" width="880" />
  </a>
</p>

<p align="center">
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/guides/installation.md"><strong>Install and start</strong></a> ·
  Watch the demo ·
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/README.md">Documentation</a> ·
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/development/extensions.md">Build a plugin</a>
</p>

## Why dsh-tingfeng

An Agent that starts every session from scratch keeps asking what it was already told. Putting everything into one memory store is no better: it either floods each turn or misses what matters. dsh-tingfeng gives DeepSeek Harness memory that is layered, visible and composable, and skills that improve with use.

- **The right memory for each turn.** Preferences and working facts stay in context. Project documents and long-term evidence are searched only when a question needs them.
- **You can see what a turn used.** Under each reply, the turn memory bar lists the documents and memories the turn read and wrote, and one click opens each in the Memory System. The Memory System shows everything that is stored and lets you edit it.
- **Save to memory in one click.** When a conversation turns up a fact worth keeping, the brain mark under the reply hands it to a task Agent, which removes duplicates, distils it and writes it to the right Memory Space, or saves it where you choose: working memory, your profile or a Memory Space. The receipt says where it went.
- **Compose it on the Plugins page.** Choose a main strategy and optional enhancements, and switch them without moving any data. Every component has its own page for its settings.
- **Keep data where you want it.** Local by default with Mnemon Native, or one of eight third-party Providers. Storage can be global, per workspace, centralized or in a directory you choose, with ZIP backup.
- **Extend it.** Sources and Strategies are ordinary DSH plugins built on public SDKs. An installed component gets the same pages and switches as the shipped ones.

## See it in action

These recordings come from a real WebUI with the live DeepSeek model answering, on a seeded, fictional project, Lumen. Waits for the model play faster, marked in the lower right corner.

**Save a new fact to memory.** A reply reports a new measurement. Select the brain mark under it, cut the candidate down to the sentence worth keeping and send it to the task Agent; the receipt names the Memory Space it went to and opens it in one click.

<p align="center">
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/guides/ui-guide.md#save-to-memory"><img src="https://raw.githubusercontent.com/tingfeng-droid/dsh-tingfeng/main/docs/assets/webui-v0.5.32/en/save.gif" alt="Save to memory: edit the candidate, look at where it can go and keep Let the Agent decide, send it to the task Agent, then view the new memory from the Saved receipt" width="880" /></a>
</p>

**See all memory in one place.** Status, runtime memory, Project Documents and Memory Spaces live in the Memory System. The graph links memories through the entities they mention, and Ask Agent answers with the memories it cites, by content.

<p align="center">
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/guides/ui-guide.md#the-memory-system"><img src="https://raw.githubusercontent.com/tingfeng-droid/dsh-tingfeng/main/docs/assets/webui-v0.5.32/en/memory.gif" alt="The Memory System: status, runtime memory, a document, the Memory Spaces graph, then an Agent answer with citations" width="880" /></a>
</p>

**Compose memory on the Plugins page.** One main strategy, its memory sources and optional enhancements, each switch applying at once. Every component has its own page, and storage, backup and interface settings live here too.

<p align="center">
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/guides/ui-guide.md#on-the-plugins-page"><img src="https://raw.githubusercontent.com/tingfeng-droid/dsh-tingfeng/main/docs/assets/webui-v0.5.32/en/plugins.gif" alt="DSH's Plugins page, then dsh-tingfeng's page: memory composition, the main strategy menu, the Layered strategy's and Memory Spaces' pages, then storage and interface" width="880" /></a>
</p>

Every step is explained in the UI guide; all screens, recordings and the capture environment are in the v0.5.32 gallery.

## Three kinds of memory

| Memory | Keep here | How it reaches the Agent |
|---|---|---|
| **Runtime memory** | Preferences, working agreements, facts needed on the next turn | Injected every turn as compact USER.md and MEMORY.md |
| **Project Documents** | Designs, investigations, procedures and handoffs | Searched first, then read when relevant |
| **Memory Spaces** | Durable facts, decisions, entities and their relationships | Recalled on demand from the enabled Providers |

The default **Layered strategy** keeps runtime memory resident and reads the other two on demand. The **General strategy** offers every available source within one budget and lets the model decide how to use each. A **memory space** is one named, Provider-backed scope for long-term evidence; the Chinese product term is 记忆空间.

## Quick start

DSH loads the bundled `cordis.patch.yml` automatically. Do not copy its `insert` block into your profile: duplicate Mnemon entries prevent Settings from saving. See [manual-installation recovery](docs/en/guides/installation.md#settings-cannot-save-after-manual-installation) if you already copied it.

New to DSH? [Install and start](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/guides/installation.md) walks from an empty machine to your first memory, with a screenshot for every step. The short version, with [Node.js](https://nodejs.org/) 22.19 or later:

```sh
npm install --global pnpm
npx @deepseek-ai/dsh web
```

<p align="center">
  <a href="https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/guides/installation.md"><img src="https://raw.githubusercontent.com/tingfeng-droid/dsh-tingfeng/main/docs/assets/install-v0.5.19/en/install.gif" alt="On the Plugins page: Add plugin, type dsh-tingfeng, Install, Enable now; the Memory System appears in the sidebar" width="880" /></a>
</p>

1. In the page that opens, click **Plugins → Add plugin**, type `dsh-tingfeng`, click **Install**, then **Enable now**.
2. Open **Memory System** in the sidebar. **Status** shows each memory component and Provider.
3. Tell a conversation something to remember. The turn memory bar under the reply lists what the turn read and wrote, and the brain mark saves a reply to memory.
4. For Memory Spaces, install the Mnemon CLI for Mnemon Native with `npm install --global @mnemon-dev/mnemon`, or enable another Provider on the Memory Spaces page.
5. Choose the main strategy and enhancements under **Plugins → dsh-tingfeng**.

dsh-tingfeng supports published DSH `0.4.0-alpha.1` and `0.3.0-rc.1`, and retains support for `0.2.2-rc.1`, the `0.2.1` RC line and `0.2.0-rc.2`. RC1 and later require Node.js >=24.9.0; older Hosts follow their own Node.js requirements. The same package serves the desktop app's Plugins page, `dsh plugin --profile web add dsh-tingfeng` on the command line, and Headless with `dsh plugin --profile headless add dsh-tingfeng`; older hosts keep the release [compatibility and upgrades](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/reference/compatibility.md) names for them. [Getting started](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/guides/getting-started.md) continues from here, and [compatibility and upgrades](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/reference/compatibility.md) covers existing installations.

**Upgrading a profile from 0.2.x to 0.3.0 needs one extra step.** The plugin's framework peers must match the Host, or every session fails to open while the app itself still starts. Raise `@deepseek-ai/cordis` to `4.2.0` and `@deepseek-ai/dsh-typert-protocol` to `0.3.0-rc.1` in the profile's `package.json` before restarting; the compatibility gate reads `engines.dsh` only and will not catch this for you. Details in [compatibility and upgrades](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/reference/compatibility.md).

## Three optional memory-hygiene features

In long use the problem is not that memory holds too little. It is that what it holds drifts out of step with reality and nobody notices. Each feature below addresses one form of that drift, and **all three are off by default**:

| Feature | Problem | What it does |
|---|---|---|
| **Short handles** | A 36-character UUID cannot be remembered, and every rewrite changes it | One `Z001`-style label per entry, recognised by the retrieval tools |
| **Index generation** | A hand-maintained index goes stale silently after a rename | Rewrites the marked region, checks it three ways, writes nothing on failure |
| **Write gate** | "Read the skill before writing" was executed 39% of the time | Refuses the first write of each turn so the skill actually gets read |

### Short handles

Mnemon addresses entries by UUID, and the CLI has no update — **a rewrite is a new row plus a soft-delete of the old one, so the UUID always changes**. Remembering that UUID therefore stops working the moment the entry is reorganised.

A short handle gives each entry a `Z001`-style label. **It points at the current row rather than naming a stable identity**: a rewrite allocates a new handle, a deletion discards it, and **numbers are never reused** — reusing one would make `Z015` in an earlier conversation name a different entry.

The retrieval tools check for a handle before running a normal retrieval and return that one entry when it resolves (`mode: handle`, `score: 1`). Anything unrecognised or no longer present **falls back to normal retrieval** rather than erroring or returning nothing.

**Known limit**: handles work only inside the plugin's tools. `mnemon` is a third-party CLI that knows nothing about them, so a shell retrieval still does an ordinary lexical match. Keep using anchor words for batch and scripted work.

### Index generation

The index is **injected every turn**, which makes its failures worse than those of an ordinary generated file: **a stale index is repaired by the next successful run, but a wrong index keeps being repeated to the model**. The rendered block is therefore checked before it reaches disk, and **any failure means nothing is written**:

- the number of data rows equals the number of entries read
- every row carries a handle — no blanks, no placeholder dash
- no description merely restates its own title

Writes are deferred by a **quiet period**: a run that changes the library six times writes the file once, after it stops moving. `provider: none` calls no model at all and falls back to a summary line in the body or the first heading — **usable on a machine without a local model**.

### Write gate

A skill enters context only when the `skill` tool opens it. A rule recorded in memory saying "read it before writing" was measured at 39% — **having read a rule is not the same as following it**.

The gate replaces remembering with being stopped: **it refuses the first write of each turn and lets the second through**. Refusing every time stalls a turn, and once a turn stalls nobody knows where.

- **Writes only**: every retrieval and inspection tool is never refused
- **Four files only**: the two runtime-memory projections and the two rule files; scratch files stay writable
- **Shell writes are covered, and the criterion is the destination**: `cp index /tmp/bak` is allowed because the source is not a destination, while `echo x > index` is refused

**Known limit**: writing through an interpreter expression or a helper script gets through. Parsing the destination of an arbitrary program is not possible, and every widening costs a false refusal on a read — the gate exists to make the skill be read, not to stop a determined writer.

See the [configuration reference](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/reference/configuration.md).

## How it works

[![Source facts flow through a Strategy and Core validation into one View for the DSH Host](https://raw.githubusercontent.com/tingfeng-droid/dsh-tingfeng/main/docs/assets/diagrams/en/composable-memory.png)](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/development/architecture.md)

- **Sources** own memory and its operations: Runtime memory, Project Documents and Memory Spaces, whose Providers are its children.
- A **Strategy** decides how the available Sources take part in a turn: what stays resident, what can be searched, and which tools and budgets apply. Enhancements add to it through standard slots.
- **Core** validates the result into one immutable **View** for the turn. The DSH Host pins it to that turn and controls tool access.

The same public contracts serve the shipped plugins and external repositories. [Architecture](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/development/architecture.md) explains ownership, the turn lifecycle and the UI regions components contribute to.

## Pairing with `dsh-compaction-vcc`: rules and memory stay verbatim after compaction

An **optional** pairing. Each plugin works on its own; you only get the full effect with both.

**Background.** DSH's default compaction is LLM summarization: when the context nears its threshold, a model rewrites an older span into a summary. The problem is not that it gets shorter — it is that it gets **rewritten**. The summary reads fluently and looks factual, and the model then treats **its own summary as a factual premise**. One paraphrased number, one softened constraint, one dropped precondition is enough to put an entire downstream reasoning chain on a false footing.

For **dialogue**, what that mostly costs is precision. For **rules and memory**, what it costs is **behaviour itself**: "when the conclusion conflicts with the evidence, change the conclusion" summarized as "be careful with conclusions" is a different instruction — and the model has no way to notice it was edited.

[`dsh-compaction-vcc`](https://github.com/tingfeng-droid/dsh-compaction-vcc) takes the other route: **LLM-free conversation compilation**. It never calls a model and never rewrites a word; it only moves original tokens, and every elision leaves a `(seq N)` pointer that the `recall` tool restores verbatim.

**The two plugins connect through one flag:**

| Component | Responsibility |
|---|---|
| `dsh-compaction-vcc` | Keeps dialogue verbatim; elisions become `(seq N)` pointers, recallable |
| **`dsh-tingfeng`** (this plugin) | Re-injects rules and memory **verbatim** after compaction; tags injected blocks with its own `source.kind` |
| `elideCheckpointInjectedBodies: true` | Lets the engine replace the *stale* memory copy inside an old checkpoint with a one-line pointer — this plugin injects a fresh one anyway |

```
no summarizer anywhere in the loop — nothing in the context is ever rewritten
```

**What you get:** after many compactions, the agent can still quote your rules word for word, still tell a number *you measured* from a number *it estimated*, and still recall which conclusions were overturned. With summarization compaction, those three collapse into one fluent paragraph that reads like fact.

**Install the compaction half:**

```bash
dsh plugin --profile web add dsh-compaction-vcc
```

This plugin works without it — but compaction then still goes through the official summarizer, and rules and memory still get rewritten in long sessions.

## The three projects, and why they stay verbatim

Three standalone projects, each installable on its own. They share exactly one principle: **generate nothing, rewrite nothing — move original text only.**

```
compaction   dsh-compaction-vcc   No model call, not one word rewritten; every elision keeps a (seq N) pointer
     ↓                            → shorter context, but everything cut is still readable
memory       dsh-tingfeng        Re-injects rules and memory verbatim after compaction
     ↓                            → the context was compacted; the rules were not rewritten
recall       dsh-tingfeng2       Finds original text across past sessions; credential-shaped values masked
```

| Project | What it settles | Without it |
|---|---|---|
| [`dsh-compaction-vcc`](https://github.com/tingfeng-droid/dsh-compaction-vcc) | Compaction never rewrites | Details get "summarized" into plausible-sounding wording nobody can spot |
| **`dsh-tingfeng`** (this plugin) | Rules and memory survive compaction verbatim | Rules drift into a different meaning across a long session |
| [`dsh-tingfeng2`](https://github.com/tingfeng-droid/dsh-tingfeng2) | Past sessions stay searchable | Past conclusions are only as good as memory |

One concrete case: a session runs all day and gets compacted a dozen times. You ask what a decision last week actually said — the first keeps the cut text readable inside this session, this plugin keeps the rules unedited, and the third still finds last week's session in full.

The verification method behind all of this (14 rounds of red-teaming, the probes, and how a release is honestly closed with known gaps) is written up in **[red-team-loop](https://github.com/tingfeng-droid/dsh-tingfeng2/tree/main/docs/red-team-loop)**.

## Official plugins

The Starter pins a tested combination of independently versioned packages. One main strategy runs at a time; the enhancements are off until you turn them on.

| Package | Role | Default |
|---|---|---|
| [dsh-tingfeng-source-runtime](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/plugins/dsh-tingfeng-source-runtime/README.md) | Runtime memory: USER.md, MEMORY.md, revisions and local storage | On |
| [dsh-tingfeng-source-documents](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/plugins/dsh-tingfeng-source-documents/README.md) | Project Documents: Markdown, search, revisions and archiving | On |
| [dsh-tingfeng-source-memory-spaces](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/plugins/dsh-tingfeng-source-memory-spaces/README.md) | Memory Spaces: durable evidence and their Providers | On |
| [dsh-tingfeng-strategy-default-three-tier](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/plugins/dsh-tingfeng-strategy-default-three-tier/README.md) | Layered strategy: resident runtime memory, the rest on demand | Selected |
| [dsh-tingfeng-strategy-general](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/plugins/dsh-tingfeng-strategy-general/README.md) | General strategy: every available source in one budget | Off |
| [dsh-tingfeng-strategy-auto-capture](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/plugins/dsh-tingfeng-strategy-auto-capture/README.md) | Active capture: in-turn guidance to keep useful facts | Off |
| [dsh-tingfeng-strategy-light-context](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/plugins/dsh-tingfeng-strategy-light-context/README.md) | Light context: a shared ceiling on resident context | Off |
| [dsh-tingfeng-strategy-scoped](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/plugins/dsh-tingfeng-strategy-scoped/README.md) | Scoped composition: ordered sources and a writable subset | Off |

Memory Spaces Providers: **[Mnemon Native](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/plugins/dsh-tingfeng-provider-mnemon-native/README.md)** (default, local, shipped in the package). The external Providers (OpenViking, Honcho, Mem0, Hindsight, Holographic, RetainDB, ByteRover, Supermemory) each publish on their own and install separately — they are neither in this repository nor bundled. See the [Provider guide](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/guides/memory-providers.md).

## Build your own

Define a Source or Strategy with `dsh-tingfeng/extension-sdk`, add an enhancement through the standard slots, or write a Memory Spaces driver with `dsh-tingfeng-source-memory-spaces/provider-sdk`. A component can also add its own settings and Status card to the pages dsh-tingfeng shows. Your repository owns its manifest, dependencies, tests and build; DSH installs and mounts it, and choosing it as the main strategy is a separate decision.

Start with the [plugin author guide](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/development/extensions.md). Discuss new capabilities and Providers in an Issue before a pull request; see [CONTRIBUTING](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/CONTRIBUTING.md).

## Data and trust

- Runtime memory and Project Documents are local files; Mnemon Native is local. Third-party Providers use their own services and scopes.
- Turning a component off does not erase its memory, and changing the storage location does not move data. Use ZIP backup to carry it.
- Skills keeps its evolution data (suggestions, test cases and the conversations reviews read, with secrets redacted) in the local storage root, outside backups. An Agent follows a skill from the market as written, so preview it before installing.
- Git sync publishes the same Mnemon Pack payload as readable files to a repository you own, so another machine can pull it, with **Sync now**, **Check remote** before anything is written, or **Automatic sync**. When two machines wrote one subject differently, both wordings stay until you accept and apply a **Memory reconciliation** plan; see [Git repository sync](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/guides/operations.md#git-repository-sync).
- Saved Provider credentials stay on the Host and are never exported. Backups still contain private memory; protect them.
- Sources and Strategies are trusted in-process JavaScript, not sandboxed code. Remembered history never outranks current instructions.

[Backup and recovery](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/guides/operations.md) · [Security policy](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/SECURITY.md) · [Release history](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/releases/README.md) · [Roadmap](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/roadmap.md)

## Develop and verify

```sh
pnpm install --frozen-lockfile
pnpm verify
pnpm verify:plugins
```

Use Node.js `^22.19.0 || >=24.0.0` and pnpm. `node scripts/serve-e2e.mjs` starts a disposable real WebUI; add `--docs-demo` for the seeded project behind these screenshots, and `--live-model` to have the DeepSeek API answer, with the key read from `DEEPSEEK_API_KEY`. Mechanical tests are not claims about model accuracy or live cloud Providers. [Development and verification](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/docs/en/development/README.md).

## Star History

<a href="https://www.star-history.com/?repos=omdsh-dev%2Fdsh-mnemon&type=timeline&legend=bottom-right">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=omdsh-dev/dsh-mnemon&type=timeline&theme=dark&legend=bottom-right" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=omdsh-dev/dsh-mnemon&type=timeline&legend=bottom-right" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=omdsh-dev/dsh-mnemon&type=timeline&legend=bottom-right" />
 </picture>
</a>

## License

Split license since 2.0.0 — see [LICENSE](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/LICENSE): upstream work and third-party contributions remain **MIT** (Copyright (c) 2026 dsh-external contributors); this fork's additions and modifications are **MITNA-1.0 (MIT + NO ANTHROPIC)** (SPDX `LicenseRef-MITNA-1.0`), which excludes Anthropic's company, people acting for it, and its models/products/services, and also anyone who processes the covered work with Claude, Claude Code, or any other Anthropic model, product, or service — even in their own personal projects. Not OSI-approved open source. Third-party providers keep their own licenses and terms; see [Third-party notices](https://github.com/tingfeng-droid/dsh-tingfeng/blob/main/THIRD_PARTY_NOTICES.md).
