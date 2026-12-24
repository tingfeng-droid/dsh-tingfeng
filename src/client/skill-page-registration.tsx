import { installMemorySourceUI, type MemorySourceUIContext, type MemorySourcePageProps } from './extension-sdk.ts'
import { SkillsManagerPage } from './SkillsManagerPage.tsx'

// Management-only slot namespace: no memory Source, prompt, route or model tool
// is registered. Its navigation stays under Tools while the model runs without it.
// The page component is installed here, so the registered slot actually renders.
function SkillsMount(props: MemorySourcePageProps) {
  if (props.connection === undefined) return null
  return <SkillsManagerPage connection={props.connection} locale={props.locale} {...(props.writable === undefined ? {} : { writable: props.writable })} {...(props.active === undefined ? {} : { active: props.active })} {...(props.refreshKey === undefined ? {} : { refreshKey: props.refreshKey })} {...(props.sessionId === undefined ? {} : { sessionId: props.sessionId })} {...(props.workspaceId === undefined ? {} : { workspaceId: props.workspaceId })} />
}

export function installSkillsMemoryUI(ctx: MemorySourceUIContext): () => void {
  return installMemorySourceUI(ctx, {
    sourceTypeId: 'skills',
    pages: [{ id: 'skills', order: 800, label: () => '技能管理', navigation: { group: 'tools', glyph: '✦', primary: true, detail: 'SKILL.md · 历史 · 回收站 · 精简市场' }, component: SkillsMount }],
  })
}
