// 凭证状态判断与输入校验辅助

import {
  type CredentialPrincipal,
  type StoredCredential,
  CredentialSchemaError,
  parseCredentialPrincipal,
} from './credentialSchema';
import { CredentialStoreError } from './credentialFile';

/** 临时凭证的默认有效期 */
export const PROVISIONAL_TTL_MS = 10 * 60 * 1000;

/** 判断临时凭证是否已过期 */
export function isExpired(credential: StoredCredential, now: number): boolean {
  return (
    credential.state === 'provisional' &&
    now - credential.createdAt >= PROVISIONAL_TTL_MS
  );
}

/** 读取并校验注入时钟 */
export function readClock(clock: () => number): number {
  let value: number;
  try {
    value = clock();
  } catch {
    throw new CredentialStoreError('credential store clock failed');
  }
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new CredentialStoreError('credential store clock is invalid');
  }
  return value;
}

/** 返回冻结的凭证副本，避免外部修改内存状态 */
export function cloneCredential(credential: StoredCredential): StoredCredential {
  return Object.freeze({
    ...credential,
    principal: Object.freeze({ ...credential.principal }),
  });
}

/** 校验写入侧主体输入 */
export function parseInputPrincipal(
  principal: CredentialPrincipal,
): CredentialPrincipal {
  try {
    return parseCredentialPrincipal(principal);
  } catch (error) {
    if (error instanceof CredentialSchemaError) {
      throw new CredentialStoreError(error.message);
    }
    throw error;
  }
}
