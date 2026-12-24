/**
 * Legacy adapter kept for direct imports. The Host now dispatches the skill
 * library through `src/host/rpc.ts`'s typed `SkillLibraryPort`, so nothing in
 * `src/` wires this module any more; it forwards the same operations for any
 * caller that still passes a `dshTingfengSkills` lookup.
 */
import type { SkillsService } from '../skill-api.ts'
import type { HostRpcHandler } from './dsh.ts'

/** Local management plane only; never a Source route, action or prompt contribution. */
export function skillRpc(host: { get(name: string): unknown }, _directory: string, write: boolean): HostRpcHandler {
  return async (endpoint, raw) => {
    let opened: Record<string, unknown> | undefined
    try {
      const input: Record<string, any> = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw as Record<string, any> : {}
      const workspace = typeof input.workspaceId === 'string' ? input.workspaceId : undefined
      const library = host.get('dshTingfengSkills') as SkillsService | undefined
      if (library === undefined) return { ok: false, error: { code: 'internal', message: '技能管理当前未启用，请检查插件加载状态', details: {} } }
      const op = endpoint.slice('skills-'.length)
      if (!write) {
        if (op === 'overview') return { ok: true, value: await library.overview(host.get('workspaceRegistry') !== undefined ? workspace : undefined) }
        if (op === 'read') return { ok: true, value: await library.detail(input.target, workspace) }
        if (op === 'file') return { ok: true, value: await library.file(input.target, String(input.path ?? 'SKILL.md')) }
        if (op === 'trash-preview') return { ok: true, value: await library.restorePreview(input) }
        if (op === 'market') return { ok: true, value: await library.market() }
        if (op === 'preview') return { ok: true, value: publishPreview(await library.preview(input)) }
        if (op === 'staged') return { ok: true, value: await library.staged() }
        if (op === 'staged-file') return { ok: true, value: await library.stagedFile(input, String(input.path ?? 'SKILL.md')) }
        if (op === 'roots') return { ok: true, value: { roots: library.roots(workspace), dshHome: library.homeDsh } }
      } else {
        if (op === 'save') opened = await library.save(input) as any
        else if (op === 'invocation') opened = await library.switchInvocation(input) as any
        else if (op === 'rename') opened = await library.rename(input) as any
        else if (op === 'rollback') opened = await library.rollback(input) as any
        else if (op === 'remove') opened = await library.remove(input) as any
        else if (op === 'restore') opened = await library.restoreTrash(input) as any
        else if (op === 'purge') opened = await library.purgeTrash(input) as any
        else if (op === 'empty-trash') opened = await library.emptyTrash(input) as any
        else if (op === 'stage') opened = publishPreview(await library.stagePackage(input.archive ? { ...input, confirm: true } : input)) as any
        else if (op === 'install') opened = await library.installStaged(input) as any
        if (opened !== undefined) return { ok: true, value: opened }
      }
      return { ok: false, error: { code: 'bad-request', message: 'Unknown skill-management operation', details: { issues: [] } } }
    } catch (error) { return { ok: false, error: { code: 'internal', message: error instanceof Error ? error.message : String(error), details: {} } } }
  }
}
function publishPreview(result: any) {
  if (!result || typeof result !== 'object') return result
  const { packages: _packages, ...rest } = result
  if (!Array.isArray(result.files)) return rest
  return { ...rest, files: result.files.map((f: any) => ({ path: f.path, bytes: f.bytes ?? f.data?.length ?? 0, ...(f.sha256 === undefined ? {} : { sha256: f.sha256 }), ...(typeof f.text === 'string' ? { text: f.text } : {}), ...(f.binary === true ? { binary: true } : {}) })) }
}
