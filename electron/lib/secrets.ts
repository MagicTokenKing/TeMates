import { safeStorage } from 'electron';

export interface SecretCodec {
  /** Whether the OS-backed credential store is in use. */
  secure: boolean;
  encrypt(plain: string): string;
  decrypt(cipher: string): string;
}

/**
 * Encrypts secrets with Electron safeStorage (DPAPI on Windows, Keychain on
 * macOS, libsecret on Linux). Falls back to base64 with an explicit prefix when
 * the OS keyring is unavailable so the app remains usable.
 */
export function createSecretCodec(): SecretCodec {
  let available = false;
  try {
    available = safeStorage.isEncryptionAvailable();
  } catch {
    available = false;
  }

  return {
    secure: available,
    encrypt(plain: string): string {
      if (!plain) return '';
      if (available) {
        try {
          return `enc:${safeStorage.encryptString(plain).toString('base64')}`;
        } catch {
          /* fall through to base64 */
        }
      }
      return `b64:${Buffer.from(plain, 'utf8').toString('base64')}`;
    },
    decrypt(cipher: string): string {
      if (!cipher) return '';
      try {
        if (cipher.startsWith('enc:')) {
          return safeStorage.decryptString(Buffer.from(cipher.slice(4), 'base64'));
        }
        if (cipher.startsWith('b64:')) {
          return Buffer.from(cipher.slice(4), 'base64').toString('utf8');
        }
      } catch {
        return '';
      }
      return '';
    }
  };
}
