type Count = { kind: string; source: string; hits: number }
export function shopActivity(rows: Count[], source: 'direct' | 'sign') {
  const sum = (kind: string) =>
    rows
      .filter((r) => r.source === source && r.kind === kind)
      .reduce((a, r) => a + Number(r.hits), 0)
  const views = sum('product'),
    starts = sum('handoff')
  return {
    views,
    adds: sum('basket'),
    starts,
    per100: views ? Math.round((1000 * starts) / views) / 10 : null,
  }
}
