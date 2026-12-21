import { createPrivateKey, sign } from 'node:crypto';

import { prisma } from '@haru/database';
import { decryptSecret, encryptSecret } from '@haru/payments';

/**
 * Sign in with Apple - só o que o Supabase não faz: guardar o refresh token no login e
 * REVOGÁ-LO na exclusão da conta (exigência da App Store, guideline 5.1.1(v)).
 *
 * Env: só APPLE_SIGNIN_P8 (conteúdo do .p8; aceita "\n" literal) - a mesma key do cron
 * /api/cron/apple-secret. Team/Key/Services ID são públicos, ficam fixos como lá.
 * Sem a env tudo vira no-op: login nunca quebra por causa disso.
 */
const TEAM_ID = 'RRXGA4T7VR';
const KEY_ID = '93HUR3ZNBZ';
/** client_id da web (Services ID) e do app nativo (bundle ID). */
export const APPLE_SERVICES_ID = 'com.demandae.web';
export const APPLE_BUNDLE_ID = 'com.demandae.app';

const APPLE = 'https://appleid.apple.com';

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

/** client_secret = JWT ES256 assinado com a chave .p8 (vale 5 min, gerado a cada uso). */
function clientSecret(clientId: string): string | null {
  const p8 = process.env.APPLE_SIGNIN_P8;
  if (!p8) return null;

  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'ES256', kid: KEY_ID }));
  const payload = b64url(
    JSON.stringify({ iss: TEAM_ID, iat: now, exp: now + 300, aud: APPLE, sub: clientId }),
  );
  const key = createPrivateKey(p8.replace(/\\n/g, '\n'));
  const signature = sign('sha256', Buffer.from(`${header}.${payload}`), {
    key,
    dsaEncoding: 'ieee-p1363', // JWT quer r||s cru, não DER
  });
  return `${header}.${payload}.${b64url(signature)}`;
}

async function applePost(path: string, body: Record<string, string>): Promise<Response> {
  return fetch(`${APPLE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(10_000),
  });
}

/** Grava (criptografado) o refresh token da Apple na conta do cliente. */
export async function saveAppleRefreshToken(
  accountId: string,
  clientId: string,
  refreshToken: string,
): Promise<void> {
  await prisma.customerAccount.update({
    where: { id: accountId },
    data: { appleRefreshToken: encryptSecret(refreshToken), appleClientId: clientId },
  });
}

/**
 * App nativo: a Apple entrega um authorizationCode (uso único, 5 min). Troca por refresh
 * token e guarda. Best effort - falha só loga (o login já aconteceu).
 */
export async function storeAppleTokenFromCode(accountId: string, code: string): Promise<void> {
  const secret = clientSecret(APPLE_BUNDLE_ID);
  if (!secret) return;
  try {
    const res = await applePost('/auth/token', {
      client_id: APPLE_BUNDLE_ID,
      client_secret: secret,
      code,
      grant_type: 'authorization_code',
    });
    const data = (await res.json()) as { refresh_token?: string; error?: string };
    if (!res.ok || !data.refresh_token) {
      console.error('[apple] troca do code falhou', res.status, data.error);
      return;
    }
    await saveAppleRefreshToken(accountId, APPLE_BUNDLE_ID, data.refresh_token);
  } catch (err) {
    console.error('[apple] troca do code falhou', err);
  }
}

/**
 * Revoga o acesso do app na Apple (exclusão de conta). Best effort: a exclusão segue
 * mesmo se a Apple falhar - o dado do nosso lado some de qualquer jeito.
 */
export async function revokeAppleToken(account: {
  appleRefreshToken: string | null;
  appleClientId: string | null;
}): Promise<void> {
  if (!account.appleRefreshToken || !account.appleClientId) return;
  const secret = clientSecret(account.appleClientId);
  if (!secret) return;
  try {
    const res = await applePost('/auth/revoke', {
      client_id: account.appleClientId,
      client_secret: secret,
      token: decryptSecret(account.appleRefreshToken),
      token_type_hint: 'refresh_token',
    });
    if (!res.ok) console.error('[apple] revoke falhou', res.status, await res.text());
  } catch (err) {
    console.error('[apple] revoke falhou', err);
  }
}
