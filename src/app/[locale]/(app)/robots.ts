/* eslint-disable no-restricted-exports */
import { headers } from 'next/headers'
import { fetchTenantByDomain } from '@/utilities/fetchTenantByDomain'
import { mayIndexPortal } from '@/utilities/mayIndexPortal'

export default async function robots() {
  const originHost = (await headers()).get('host') || ''
  const baseUrl = (originHost.startsWith('localhost')?'http://':'https://')+originHost
  // A portal built FOR a prospect carries their business name before they have
  // agreed to anything. Keep it out of search until someone claims it; the flag
  // flips itself the moment an invite is accepted. @see utilities/isPortalClaimed
  try {
    const host = (await headers()).get('host') || ''
    const tenant = host ? await fetchTenantByDomain(host) : null
    if (tenant && !(await mayIndexPortal(tenant))) {
      return { rules: [{ userAgent: '*', disallow: '/' }] }
    }
  } catch {
    // A robots.txt that fails to render is worse than a permissive one.
  }

  return {
    host: baseUrl,
    rules: [
      {
        userAgent: '*',
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  }
}
