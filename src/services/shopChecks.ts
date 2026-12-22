type Audit = { unlinked: unknown; untracked: unknown; conflicts: unknown }
export function shopChecks(
  audit: Audit | undefined,
  total: number | undefined,
  ready: number,
  quoteFailed: boolean,
) {
  const notes: string[] = []
  if (total === undefined)
    notes.push(
      'Catalog unavailable. Check the connected API shop and product read access, then refresh.',
    )
  else if (!total)
    notes.push('No supplier drafts found. Check the selected shop before importing a design.')
  else if (ready < total)
    notes.push(
      'Some drafts need attention. Compare the saved SKU, cost and US shipping profile against Printify before retrying.',
    )
  else
    notes.push(
      'Catalog checks passed for ' + ready + ' draft(s). A sample quote can verify shipping.',
    )
  if (quoteFailed)
    notes.push(
      'Quote unavailable. Verify order read access and the selected variant, then retry a sample city. Do not grant write access.',
    )
  if (
    !audit ||
    [audit.unlinked, audit.untracked, audit.conflicts].some((n) => !/^\d+$/.test(String(n)))
  )
    notes.push('Order checks incomplete. Refresh before drawing conclusions.')
  else {
    if (Number(audit.conflicts))
      notes.push(
        'Duplicate references. Compare local lines with the supplier record before making any changes.',
      )
    if (Number(audit.unlinked))
      notes.push(
        'Missing links. Match the order and variant in the supplier dashboard. Do not resubmit.',
      )
    if (Number(audit.untracked))
      notes.push(
        'Tracking missing. Check the carrier scan against the shipment before notifying the buyer.',
      )
    if (!Number(audit.unlinked) && !Number(audit.untracked) && !Number(audit.conflicts))
      notes.push('No local order exceptions detected in the last 90 days.')
  }
  return notes
}
