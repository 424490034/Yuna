// info 由借用登录登记处派生同步只读视图（供门控/列表按需读取）

import type { OmpOAuthCredential } from './credentialGate';
import type { OmpLentCredentialView } from './credentialSourceTypes';
import type { CredentialSources } from './credentialSources';

// info 取 provider 首个未退役、未过期的借用 OAuth 凭据；无则 undefined
export function createLentCredentialView(sources: CredentialSources): OmpLentCredentialView {
  return {
    resolve(provider: string, now: number = Date.now()): OmpOAuthCredential | undefined {
      for (const row of sources.active(provider)) {
        const expiresAt = row.credential.expiresAt;
        if (typeof expiresAt === 'number' && expiresAt > now) return { ...row.credential };
      }
      return undefined;
    },
  };
}
