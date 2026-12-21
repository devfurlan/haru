// POST /api/mobile/v1/auth/oauth - garante o CustomerAccount depois do login com Google/Apple
// no app. O app já trocou o code por sessão (Supabase) e manda o Bearer; aqui a gente
// cria a conta do domínio se ainda não existir. Idempotente: serve login e cadastro.
import { storeAppleTokenFromCode } from '@/lib/apple';
import { ensureCustomerAccount, getBearerUser } from '@/lib/customer-auth';
import { withinRateLimit } from '@/lib/ratelimit';

export async function POST(req: Request) {
  if (!(await withinRateLimit(req, 'oauth', 10, 60)))
    return Response.json({ error: 'Muitas tentativas. Tente em instantes.' }, { status: 429 });

  const user = await getBearerUser(req);
  if (!user) return Response.json({ error: 'Não autenticado' }, { status: 401 });

  const result = await ensureCustomerAccount(user);
  if ('error' in result) {
    // e-mail já pertence a uma conta com senha (outro authId) - não duplica.
    return Response.json(
      { error: 'Esse e-mail já tem conta com senha. Entre com sua senha.' },
      { status: 409 },
    );
  }

  // Login com Apple no app: troca o authorizationCode por refresh token (pra revogar na
  // exclusão). Best effort, não segura o login.
  const body = (await req.json().catch(() => null)) as { appleAuthorizationCode?: unknown } | null;
  if (typeof body?.appleAuthorizationCode === 'string') {
    await storeAppleTokenFromCode(result.ok.id, body.appleAuthorizationCode);
  }

  return Response.json({ ok: true });
}
