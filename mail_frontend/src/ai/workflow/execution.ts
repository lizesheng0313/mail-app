export type AuxiliaryReceipt = {
  scope: string; primary_address: string; auxiliary_address: string; bound_at: number
}
export type NodeRun = {
  status: string; duration_ms?: number | null; started_at?: number | null; finished_at?: number | null; error?: string
}
export type RunLog = {
  id: number; created_at?: number | null; node_id?: string | null; step_name?: string
  level: string; status?: string | null; message: string; duration_ms?: number | null; screenshot_url?: string
  scope?: string; child_node_id?: string
}
export function formatDuration(value?: number | null) {
  if (value == null || !Number.isFinite(value) || value < 0) return '—'
  return value < 1000 ? `${Math.floor(value)} ms` : `${(value / 1000).toFixed(2)} s`
}
export function elapsed(result: NodeRun | undefined, now: number) {
  if (!result || result.status === 'skipped') return undefined
  if (result.status === 'running' && result.started_at != null) return Math.max(0, now - result.started_at)
  return result.duration_ms
}
