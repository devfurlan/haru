import * as AppleAuthentication from 'expo-apple-authentication';
import { useState } from 'react';
import { Platform, View } from 'react-native';

import { signInWithApple } from '@/lib/apple-auth';

/**
 * Botão oficial "Entrar com Apple" (componente nativo, exigido pelas guidelines).
 * Só iOS: no Android não renderiza nada. Mesmo contrato do GoogleAuthButton.
 */
export function AppleAuthButton({
  onError,
  mode = 'continue',
}: {
  onError?: (message: string) => void;
  mode?: 'signIn' | 'continue';
}) {
  const [submitting, setSubmitting] = useState(false);
  if (Platform.OS !== 'ios') return null;

  async function handlePress() {
    if (submitting) return;
    onError?.('');
    setSubmitting(true);
    const result = await signInWithApple();
    setSubmitting(false);
    if ('error' in result) onError?.(result.error);
  }

  return (
    <View style={{ opacity: submitting ? 0.6 : 1 }}>
      <AppleAuthentication.AppleAuthenticationButton
        buttonType={
          mode === 'signIn'
            ? AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN
            : AppleAuthentication.AppleAuthenticationButtonType.CONTINUE
        }
        buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
        cornerRadius={16}
        style={{ height: 54 }}
        onPress={handlePress}
      />
    </View>
  );
}
