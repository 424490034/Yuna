// 凭证的内存状态与串行变更
// 所有变更先原子落盘再替换内存，避免磁盘与内存不一致

import { randomBytes, randomUUID } from 'node:crypto';
import { toBase64Url } from './canonical';
import {
  type CredentialPrincipal,
  type StoredCredential,
  principalKey,
} from './credentialSchema';
import {
  CredentialStoreError,
  readDocument,
  syncParentDirectory,
  writeDocumentAtomic,
} from './credentialFile';
import {
  cloneCredential,
  isExpired,
  parseInputPrincipal,
  PROVISIONAL_TTL_MS,
  readClock,
} from './credentialUtils';

export { CredentialStoreError };
export { PROVISIONAL_TTL_MS };

const MUTUAL_KEY_BYTES = 32;

/** 凭证存储，按文件路径串行化全部变更 */
export class CredentialStore {
  private persistenceTail: Promise<unknown> = Promise.resolve();

  private constructor(
    private readonly filePath: string,
    private credentials: StoredCredential[],
    private readonly now: () => number,
  ) {}

  /** 从磁盘加载；缺失文件视为空库，损坏文档整体拒绝 */
  static async load(
    filePath: string,
    options?: { now?: () => number },
  ): Promise<CredentialStore> {
    const now = options?.now ?? Date.now;
    const document = await readDocument(filePath);
    const current = readClock(now);
    const live = document.credentials.filter(
      (credential) => !isExpired(credential, current),
    );
    if (live.length !== document.credentials.length) {
      await writeDocumentAtomic(filePath, { version: 1, credentials: live });
    }
    return new CredentialStore(filePath, live, now);
  }

  /** 为指定主体创建或复用唯一临时凭证 */
  async offerProvisional(
    principal: CredentialPrincipal,
  ): Promise<{ credentialId: string; mutualKey: string }> {
    const parsed = parseInputPrincipal(principal);
    return this.enqueue(async () => {
      const key = principalKey(parsed);
      const current = this.readNow();
      const existing = this.credentials.find(
        (credential) =>
          credential.state === 'provisional' &&
          principalKey(credential.principal) === key &&
          !isExpired(credential, current),
      );
      if (existing) {
        return {
          credentialId: existing.credentialId,
          mutualKey: existing.mutualKey,
        };
      }
      const fresh: StoredCredential = {
        credentialId: randomUUID(),
        mutualKey: toBase64Url(randomBytes(MUTUAL_KEY_BYTES)),
        principal: parsed,
        state: 'provisional',
        createdAt: current,
        committedAt: null,
      };
      const next = [
        ...this.credentials.filter(
          (credential) =>
            !(
              credential.state === 'provisional' &&
              principalKey(credential.principal) === key
            ),
        ),
        fresh,
      ];
      await this.persist(next);
      return { credentialId: fresh.credentialId, mutualKey: fresh.mutualKey };
    });
  }

  /** 提交临时凭证，同一主体只保留这一条已提交记录 */
  async commit(credentialId: string): Promise<void> {
    return this.enqueue(async () => {
      const target = this.credentials.find(
        (credential) => credential.credentialId === credentialId,
      );
      if (!target) {
        throw new CredentialStoreError('credential not found');
      }
      if (target.state === 'committed') {
        return;
      }
      const current = this.readNow();
      if (isExpired(target, current)) {
        throw new CredentialStoreError('provisional credential expired');
      }
      const key = principalKey(target.principal);
      const next = [
        ...this.credentials.filter(
          (credential) =>
            credential.credentialId !== credentialId &&
            principalKey(credential.principal) !== key,
        ),
        {
          ...target,
          state: 'committed' as const,
          committedAt: current,
        },
      ];
      await this.persist(next);
    });
  }

  /** 撤销凭证，并同时清除该主体的临时后继 */
  async revoke(credentialId: string): Promise<boolean> {
    return this.enqueue(async () => {
      const target = this.credentials.find(
        (credential) => credential.credentialId === credentialId,
      );
      if (!target) {
        return false;
      }
      const key = principalKey(target.principal);
      const next = this.credentials.filter(
        (credential) =>
          credential.credentialId !== credentialId &&
          !(
            credential.state === 'provisional' &&
            principalKey(credential.principal) === key
          ),
      );
      if (next.length === this.credentials.length) {
        return false;
      }
      await this.persist(next);
      return true;
    });
  }

  /** 查询主体的已提交凭证 */
  committedFor(principal: CredentialPrincipal): StoredCredential | null {
    const parsed = parseInputPrincipal(principal);
    const key = principalKey(parsed);
    const found = this.credentials.find(
      (credential) =>
        credential.state === 'committed' &&
        principalKey(credential.principal) === key,
    );
    return found ? cloneCredential(found) : null;
  }

  /** 查询可用于认证的凭证：已提交记录或未过期临时记录 */
  findForAuth(credentialId: string): StoredCredential | null {
    const found = this.credentials.find(
      (credential) => credential.credentialId === credentialId,
    );
    if (!found) {
      return null;
    }
    if (found.state === 'provisional' && isExpired(found, this.readNow())) {
      return null;
    }
    return cloneCredential(found);
  }

  /** 列出全部凭证的只读副本 */
  list(): StoredCredential[] {
    return this.credentials.map(cloneCredential);
  }

  /** 清理过期的临时凭证 */
  async sweepExpiredProvisionals(): Promise<void> {
    return this.enqueue(async () => {
      const current = this.readNow();
      const next = this.credentials.filter(
        (credential) => !isExpired(credential, current),
      );
      if (next.length === this.credentials.length) {
        return;
      }
      await this.persist(next);
    });
  }

  /** 读取注入时钟并校验 */
  private readNow(): number {
    return readClock(this.now);
  }

  /** 原子落盘后替换内存，再同步父目录 */
  private async persist(next: StoredCredential[]): Promise<void> {
    await writeDocumentAtomic(this.filePath, { version: 1, credentials: next });
    this.credentials = next;
    await syncParentDirectory(this.filePath);
  }

  /** 串行化变更，单次失败不会破坏后续队列 */
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.persistenceTail.then(operation);
    this.persistenceTail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
}
