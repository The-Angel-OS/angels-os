import type { TaskComplexity } from './ai-gateway'

// Only chooses capacity. Roles, tools and approval gates stay with the authenticated caller.
export function leoTaskTier(text: string, roles: string[] = []): TaskComplexity {
  const input = text.trim()
  const steward = roles.some(r => r === 'super_admin' || r === 'admin' || r === 'archangel')
  const engineering = /\b(architect(?:ure)?|debug|migration|refactor|deploy(?:ment)?|rollback|security review|root cause|pull request|patch|database schema|code review)\b/i.test(input)
  const analysis = /\b(analy[sz]e|investigate|diagnose|compare|reconcile|strateg[yic]+|plan|audit|trade.?offs|recommend|design|implement|reason through)\b/i.test(input)
  if (steward && (engineering || input.length > 3500 || (analysis && input.length > 900))) return 'critical'
  if (steward || engineering || analysis || input.length > 1100) return 'high'
  if (input.length < 120 && !/\b(create|update|publish|draft|generate|summarize|translate|edit|schedule|change|send|write|delete|build|move)\b/i.test(input)) return 'low'
  return 'medium'
}

export function leoGoogleModel(tier: TaskComplexity): string {
  const defaults = {
    low: 'gemini-4-hydrogen', medium: 'gemini-helium',
    high: 'gemini-4-neon', critical: 'gemini-4-carbon',
  }
  return process.env['LEO_GOOGLE_' + tier.toUpperCase()]?.trim() || defaults[tier]
}
