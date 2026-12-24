import { useId, useState, type JSX, type ReactNode } from 'react'
import css from './Tooltip.module.css'

/**
 * Unified hover/focus tooltip for truncated names, paths and action buttons (#745).
 * Wraps its child without changing its role, visible text or accessible name; the
 * bubble appears on pointer hover or keyboard focus-within and mirrors the full text.
 */
export function Tooltip(props: { label: string; children: ReactNode; className?: string }): JSX.Element {
  const id = useId()
  const [open, setOpen] = useState(false)
  return <span className={css.wrap + (props.className === undefined ? '' : ' ' + props.className)} title={props.label}
    onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}>
    {props.children}
    {open && <span id={id} role="tooltip" className={css.bubble}>{props.label}</span>}
  </span>
}
