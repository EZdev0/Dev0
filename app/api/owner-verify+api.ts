/**
 * Retired Owner Passphrase Endpoint (`/api/owner-verify`)
 *
 * Security Policy:
 * Owner privileges are permanently locked to the single verified Owner Google
 * account (enforced in Firestore rules and Firebase Auth). Passphrase-based
 * owner claiming is permanently disabled so no other user can ever gain `owner`.
 */

function disabledResponse(): Response {
  return Response.json(
    {
      ok: false,
      verified: false,
      message:
        'Passphrase-based owner claiming is permanently disabled. Owner access is locked exclusively to the single verified Owner Google account.',
    },
    {
      status: 410,
      headers: {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    },
  );
}

export async function POST(): Promise<Response> {
  return disabledResponse();
}

export async function GET(): Promise<Response> {
  return disabledResponse();
}
