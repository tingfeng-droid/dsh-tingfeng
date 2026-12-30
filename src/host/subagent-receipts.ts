/**
 * Reading back what a delegated child returned: its structured result, the receipts of the memory tools
 * it called, which can stand in for a result it did not record, and the bounded detail of a failure.
 */
import type { HostSubagentResult, HostSubagentRun } from "./dsh.ts"

export interface CapturedSubagentResult {
  agentId: string
  value: unknown
}

export interface CapturedToolReceipt extends CapturedSubagentResult {
  name: string
  arguments: unknown
}

export function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('memory subagent returned an invalid structured result')
  return value as Record<string, unknown>
}

export function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []
}

export function safeFailureDetail(value: string): string {
  return value
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/gu, '[redacted]')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 500)
}

/**
 * Drop the echoed tool arguments an adapter appends to a malformed-JSON failure.
 * They carry the result the child was submitting, which may hold a skill body or
 * other content the failure detail must not surface (#772).
 */
function stripReceivedArguments(value: string): string {
  const index = value.search(/\r?\n\r?\nReceived arguments:\r?\n/u)
  return index < 0 ? value : value.slice(0, index)
}

/** Recover the contained DSH model/transport error without exposing the child transcript. */
export function subagentFailureDetail(run: HostSubagentRun, result: HostSubagentResult): string | undefined {
  // Prefer a provider's bounded diagnostic. In-process children publish none,
  // so fall back to the local Agent's last turn error.
  if (typeof result.diagnostic === 'string') {
    const diagnostic = safeFailureDetail(stripReceivedArguments(result.diagnostic))
    if (diagnostic !== '') return diagnostic
  }
  const events = run.localAgent === undefined ? [] : run.localAgent.session.snapshotEvents()
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event?.type !== 'turn/end') continue
    const reason = event.data.reason
    if (typeof reason !== 'object' || reason === null || Array.isArray(reason)) continue
    const error = (reason as Record<string, unknown>).error
    if (typeof error !== 'object' || error === null || Array.isArray(error)) continue
    const code = typeof (error as Record<string, unknown>).code === 'string' ? String((error as Record<string, unknown>).code) : ''
    const message = typeof (error as Record<string, unknown>).message === 'string' ? stripReceivedArguments(String((error as Record<string, unknown>).message)) : ''
    const detail = safeFailureDetail([code, message].filter(Boolean).join(': '))
    if (detail !== '') return detail
  }
  return undefined
}

export function optionalObject(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

export function addString(target: Set<string>, value: unknown): void {
  if (typeof value === 'string' && value.trim() !== '') target.add(value)
}

function addStrings(target: Set<string>, value: unknown): void {
  if (Array.isArray(value)) for (const entry of value) addString(target, entry)
}
