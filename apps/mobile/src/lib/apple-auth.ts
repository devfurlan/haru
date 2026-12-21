import * as AppleAuthentication from 'expo-apple-authentication';

import { api, ApiError } from './api';
import type { GoogleAuthResult } from './google-auth';
import { supabase } from './supabase';

/**
 * Login/cadastro com Apple (só iOS, exigido pela regra 4.8 da App Store por termos Google).
 * Fluxo nativo: a folha da Apple devolve um identityToken que o Supabase valida direto
 * (signInWithIdToken) - sem browser nem redirect. Depois garante o CustomerAccount, igual
 * ao Google (mesmo endpoint idempotente).
 */
export async function signInWithApple(): Promise<GoogleAuthResult> {
  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
    });
  } catch (e) {
    if ((e as { code?: string })?.code === 'ERR_REQUEST_CANCELED') return { canceled: true };
    return { error: 'Não foi possível iniciar o login com a Apple.' };
  }
  if (!credential.identityToken) return { error: 'Retorno da Apple inválido.' };

  const { error } = await supabase.auth.signInWithIdToken({
    provider: 'apple',
    token: credential.identityToken,
  });
  if (error)
    return { error: 'Não foi possível concluir o login com a Apple.', detail: error.message };

  // A Apple só manda o nome no PRIMEIRO login (o token não traz). Grava no metadata
  // antes do oauthEnsure, que lê full_name pra criar o CustomerAccount.
  const fullName = [credential.fullName?.givenName, credential.fullName?.familyName]
    .filter(Boolean)
    .join(' ');
  if (fullName) await supabase.auth.updateUser({ data: { full_name: fullName } });

  try {
    // authorizationCode vai junto: o backend troca por refresh token pra revogar na exclusão.
    await api.oauthEnsure(credential.authorizationCode);
  } catch (e) {
    await supabase.auth.signOut();
    const status = e instanceof ApiError ? e.status : undefined;
    return {
      error:
        status === 409
          ? 'Esse e-mail já tem conta com senha. Entre com sua senha.'
          : 'Não foi possível concluir o login. Tente novamente.',
      detail: `oauthEnsure: status=${status}`,
    };
  }

  return { ok: true };
}
