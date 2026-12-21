import { sign } from 'node:crypto';

import * as Sentry from '@sentry/nextjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TEAM_ID = 'RRXGA4T7VR';
const KEY_ID = 'MVVVGQT9QQ';
const SERVICES_ID = 'com.demandae.web';
const SUPABASE_PROJECT_REF = 'rmhlslarbamcqxdxfope';
const MAX_AGE_SECONDS = 180 * 24 * 60 * 60; // teto da Apple: 6 meses

const b64url = (v: string | Buffer) => Buffer.from(v).toString('base64url');

/** Client secret do Sign in with Apple: JWT ES256 assinado com a key .p8. */
function buildAppleSecret(p8: string): string {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'ES256', kid: KEY_ID }));
  const payload = b64url(
    JSON.stringify({
      iss: TEAM_ID,
      iat: now,
      exp: now + MAX_AGE_SECONDS,
      aud: 'https://appleid.apple.com',
      sub: SERVICES_ID,
    }),
  );
  const data = `${header}.${payload}`;
  const sig = sign('sha256', Buffer.from(data), { key: p8, dsaEncoding: 'ieee-p1363' });
  return `${data}.${b64url(sig)}`;
}

/**
 * Cron mensal (Vercel Cron - ver apps/web/vercel.json) que renova o "Secret Key" do provider
 * Apple no Supabase. O JWT vale no máximo 6 meses e, vencido, o login Apple na WEB quebra
 * calado (o nativo do iOS não usa esse secret). Rodando todo dia 1, o secret nunca passa de
 * ~1 mês de idade. Nunca logar o JWT nem a key. Protegido por CRON_SECRET (fail-closed).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response('Unauthorized', { status: 401 });
  }

  try {
    const p8 = process.env.APPLE_SIGNIN_P8?.replace(/\\n/g, '\n');
    const token = process.env.SUPABASE_ACCESS_TOKEN;
    if (!p8 || !token) throw new Error('APPLE_SIGNIN_P8 ou SUPABASE_ACCESS_TOKEN ausente');

    const res = await fetch(
      `https://api.supabase.com/v1/projects/${SUPABASE_PROJECT_REF}/config/auth`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ external_apple_secret: buildAppleSecret(p8) }),
      },
    );
    if (!res.ok) {
      // corpo da Management API não ecoa o secret enviado; seguro pra diagnóstico
      throw new Error(
        `Supabase PATCH config/auth ${res.status}: ${(await res.text()).slice(0, 300)}`,
      );
    }

    return Response.json({ ok: true });
  } catch (err) {
    console.error('[cron-apple-secret] falhou', err instanceof Error ? err.message : err);
    Sentry.captureException(err, { tags: { component: 'cron-apple-secret' } });
    return Response.json({ ok: false }, { status: 500 });
  }
}
