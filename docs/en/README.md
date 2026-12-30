# Documentation

[简体中文](../zh-CN/README.md) | **English** | [Project home](../../README.md)

dsh-tingfeng gives DeepSeek Harness three kinds of memory: **runtime memory** in every turn, **Project Documents** searched when a question needs them, and **Memory Spaces** for durable evidence on the Provider you choose. The Layered strategy is the only main strategy shipped in 3.0 and decides how they take part in each turn; you pick components on the Plugins page, and never need to manage plugins to use the system.

**The Memory composition board on the dsh-tingfeng plugin page**

## Use the system

| Task | Guide |
|---|---|
| Install from scratch on the web, the desktop app or the command line, through to the first memory | [Install and start](./guides/installation.md) |
| Store and use the first memories | [Getting started](./guides/getting-started.md) |
| Find your way around the conversation, the Memory System and the Plugins page | [UI guide](./guides/ui-guide.md) |
| Understand what each component and strategy does | [Capability map](./guides/capabilities.md) |
| Choose and connect a long-term backend | [Providers](./guides/memory-providers.md) |
| Back up, move storage or troubleshoot | [Operations](./guides/operations.md) |
| Upgrade an existing installation | [Compatibility and upgrades](./reference/compatibility.md) |

## Look up a contract

| Question | Reference |
|---|---|
| Which settings exist, where are they edited and saved? | [Configuration](./reference/configuration.md) |
| What is stored where, shared or archived? | [Storage model](./reference/storage-model.md) |
| When do reads, writes and maintenance run? | [Workflows](./reference/workflows.md) |
| Which tools, commands, RPC channels and UI regions are exposed? | [Interfaces](./reference/interfaces.md) |

## Build an extension

| Task | Developer guide |
|---|---|
| Understand Source, Strategy, View, ownership and the UI regions | [Architecture](./development/architecture.md) |
| Create a Source, Strategy, enhancement or Provider | [Plugin development](./development/extensions.md) |
| Adapt a skin to Mnemon backgrounds and transparency | [Skin development](./development/skin-integration.md) |
| Build, test and capture a real WebUI | [Development and verification](./development/README.md) |
| Version and release independent packages | [Release process](./development/releasing.md) |
| Contribute: the rules, the scripts and the design plans | [CONTRIBUTING](../../CONTRIBUTING.md) · [Scripts](../../scripts/README.md) · [Design plans](../plans/README.md) |

## What is new

3.0 is the current release line. The earlier 0.5.x notes below are kept as historical release records only; several components they mention no longer ship in 3.0.

v0.5.40 supports immediate edits to newly created Documents, explains inactive strategy maintenance and workspace ownership, fixes Skills scrolling, and verifies published DSH 0.2.2-rc.1. v0.5.39 fixes accepted-turn memory access, PTC history, Unicode activity summaries and Git authors, adds skill draft destinations, and supports current DSH RC and alpha contracts. v0.5.38 reduces redundant conversation-switch reads, respects idle-review tool guards, retains optional review quotas across restarts, and improves small-screen controls and ByteRover startup. v0.5.37 adds skill task model choices and Runtime capacity settings, improves evolution scrolling, and verifies embedding model usability. v0.5.36 fixes frozen skill-review suggestions, adds independent suggestion controls and an optional directory chooser, adapts the rc.3 model directory, and clarifies OpenViking text writes. v0.5.35 improves Skills Trash and text-only evals, preserves Runtime importance and sync overflow, fixes Provider writes and score handling, and exposes workspace identity helpers. v0.5.34 adds Skills, an experimental component that manages the DSH skills a workspace loads, improves them from your conversations with backtested drafts you adopt, keeps each skill's test cases, and installs more from skills.sh, GitHub and Agent Skills sites. v0.5.33 lets Git sync find its token whatever Git configures, offers gitee.com the user name it takes, keeps memory tasks from leaving empty conversations in DSH's lists, and documents how the desktop app updates from 0.5.30 and earlier on DSH 0.2.1. All releases · Roadmap · Historical evidence

Guides describe the current release. Screenshots and recordings come from the v0.5.32 gallery and, for Skills, the v0.5.34 Skills gallery; the installation steps from the installation gallery; dated PR records establish only their named revisions and environments. Internal Host RPCs are not an external plugin SDK.
