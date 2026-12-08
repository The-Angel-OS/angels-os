/**
 * Android Digital Asset Links — /.well-known/assetlinks.json
 *
 * Verifies ownership between spacesangels.com (and tenant subdomains) and the
 * Nimue Android Companion app (`com.angels.nimue`) for Android App Links and
 * credential/passkey sharing.
 */
import { NextResponse } from 'next/server'

const DEFAULT_SHA256_FINGERPRINTS = [
  // Google Play App Signing key (production Play Store distribution)
  'F4:56:82:84:6F:E4:80:39:93:34:34:8D:15:6C:C0:BC:E6:7B:2D:D5:31:6E:AE:CB:B4:80:99:D9:6D:0E:B0:53',
  // Local upload / release signing key (nimue-upload.jks)
  '4C:A4:71:15:92:30:39:87:D3:0A:FB:AD:CE:7D:E8:BA:ED:26:34:57:0B:42:67:F4:4D:55:54:9F:FD:13:A7:E9',
]

export async function GET() {
  const extra = (process.env.ANDROID_ASSETLINKS_EXTRA_SHA256 || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

  const fingerprints = Array.from(new Set([...DEFAULT_SHA256_FINGERPRINTS, ...extra]))

  const body = [
    {
      relation: [
        'delegate_permission/common.handle_all_urls',
        'delegate_permission/common.get_login_creds',
      ],
      target: {
        namespace: 'android_app',
        package_name: 'com.angels.nimue',
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ]

  return NextResponse.json(body, {
    status: 200,
    headers: {
      'Cache-Control': 'public, max-age=3600',
      'Access-Control-Allow-Origin': '*',
    },
  })
}
