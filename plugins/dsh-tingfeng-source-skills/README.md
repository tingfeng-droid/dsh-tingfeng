# dsh-tingfeng-source-skills

Local skill library for the Memory System's Tools group: list and edit `SKILL.md`, keep version history and a Trash, rename a skill with a preview, toggle the two native DSH invocation switches byte-for-byte reversibly, and stage third-party packages for a reviewed install. Nothing in this package enters a Model View, registers a Source, or injects prompts; it is a management UI and its data layer only.

## Use

The `dsh-tingfeng` Starter mounts this package by default as the `mnemon-skills` component. It is a tools component, not a memory Source: its page lives under the **Tools** group of the Memory System management UI and stays available when model memory is disabled.

The page manages the skill roots DSH itself reads: `<workspace>/.dsh/skills`, `<workspace>/.agents/skills`, `~/.dsh/skills` and `~/.agents/skills`.

## Safety

- Invocation switches write only the two DSH frontmatter keys `disable-model-invocation` and `user-invocable`; restoring the original state restores the original bytes exactly.
- A symlinked or junction-linked skill is read-only unless the person explicitly ticks **Allow editing the linked target**; writes go through the link without replacing it.
- Downloaded packages are extracted to this package's own staging directory (`<profile>/dsh-tingfeng-skills/staged`), never into a DSH skill root, and are only copied into `~/.dsh/skills/<name>/` after the person confirms. Archives are checked for traversal, links and size limits; no install script is run.
- Skill content is read from disk on demand; the model is never told about this page.
