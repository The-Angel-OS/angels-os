/**
 * Discard the upload transaction and tenant selector for background writes.
 * setImmediate is not a commit barrier. onMediaCreated checks visibility first.
 * Keep the authenticated user for authorship and access checks.
 */
import type { PayloadRequest } from 'payload'

export function detachedReq(req: PayloadRequest): PayloadRequest {
  return {
    ...req,
    transactionID: undefined,
    // A fresh, empty Headers: no tenant cookie, so tenant scoping falls back to
    // the tenant named on the data being written, which is the one that's true.
    headers: new Headers(),
  } as PayloadRequest
}
