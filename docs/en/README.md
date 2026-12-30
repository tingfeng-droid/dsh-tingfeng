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

**3.0.0** is the current release. See the [3.0.0 release notes](./releases/v3.0.0.md), the [3.0 migration notes](./guides/migration-3.0.md), and the [full release history](./releases/README.md). Older release notes (such as 0.5.x) are kept for reference; features they describe — the skill marketplace, built-in Git repository sync, idle review, and extra strategy packages — are not part of 3.0.

Guides describe the current release. Screenshots and recordings come from the v0.5.32 gallery and, for Skills, the v0.5.34 Skills gallery; the installation steps from the installation gallery; dated PR records establish only their named revisions and environments. Internal Host RPCs are not an external plugin SDK.
