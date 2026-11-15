import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { toBase64Url } from '../canonical';
import { CredentialStore, CredentialStoreError, PROVISIONAL_TTL_MS } from '../credentialStore';
import type { CredentialPrincipal } from '../credentialSchema';

const principal: CredentialPrincipal = {
  browser: 'chrome',
  verifiedOrigin: 'chrome-extension://abcdefghijklmnop',
  installationId: 'install-1',
};

const otherPrincipal: CredentialPrincipal = {
  browser: 'edge',
  verifiedOrigin: 'extension://abcdefghijklmnop',
  installationId: 'install-2',
};

let directory = '';
let filePath = '';

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'ybp1-credentials-'));
  filePath = join(directory, 'credentials.json');
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

/** 构造合法凭证记录 */
function credentialRecord(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    credentialId: 'aaaaaaaa',
    mutualKey: toBase64Url(new Uint8Array(32).fill(1)),
    principal: { ...principal },
    state: 'committed',
    createdAt: 100,
    committedAt: 100,
    ...overrides,
  };
}

describe('凭证临时与提交状态', () => {
  it('临时凭证落盘后可重新加载', async () => {
    const store = await CredentialStore.load(filePath);
    const offered = await store.offerProvisional(principal);
    expect(offered.credentialId).toMatch(/^[A-Za-z0-9_-]{8,128}$/);
    expect(store.committedFor(principal)).toBeNull();

    const reloaded = await CredentialStore.load(filePath);
    expect(reloaded.findForAuth(offered.credentialId)?.state).toBe('provisional');
  });

  it('同一主体重复申请复用同一临时凭证', async () => {
    const store = await CredentialStore.load(filePath);
    const first = await store.offerProvisional(principal);
    const second = await store.offerProvisional(principal);
    expect(second).toEqual(first);
    expect(store.list()).toHaveLength(1);
  });

  it('提交后成为该主体唯一已提交凭证', async () => {
    const store = await CredentialStore.load(filePath);
    const offered = await store.offerProvisional(principal);
    await store.commit(offered.credentialId);
    expect(store.committedFor(principal)?.credentialId).toBe(offered.credentialId);

    const reloaded = await CredentialStore.load(filePath);
    expect(reloaded.committedFor(principal)?.state).toBe('committed');
  });

  it('新凭证提交后替换旧已提交凭证', async () => {
    const store = await CredentialStore.load(filePath);
    const first = await store.offerProvisional(principal);
    await store.commit(first.credentialId);
    const second = await store.offerProvisional(principal);
    await store.commit(second.credentialId);

    const committed = store.list().filter((item) => item.state === 'committed');
    expect(committed).toHaveLength(1);
    expect(committed[0].credentialId).toBe(second.credentialId);
    expect(store.findForAuth(first.credentialId)).toBeNull();
  });

  it('不同主体各自保留已提交凭证', async () => {
    const store = await CredentialStore.load(filePath);
    const first = await store.offerProvisional(principal);
    const second = await store.offerProvisional(otherPrincipal);
    await store.commit(first.credentialId);
    await store.commit(second.credentialId);
    expect(store.committedFor(principal)?.credentialId).toBe(first.credentialId);
    expect(store.committedFor(otherPrincipal)?.credentialId).toBe(
      second.credentialId,
    );
  });
});

describe('凭证撤销与过期', () => {
  it('撤销已提交凭证并清除临时后继', async () => {
    const store = await CredentialStore.load(filePath);
    const first = await store.offerProvisional(principal);
    await store.commit(first.credentialId);
    const successor = await store.offerProvisional(principal);
    expect(await store.revoke(first.credentialId)).toBe(true);
    expect(store.committedFor(principal)).toBeNull();
    expect(store.findForAuth(successor.credentialId)).toBeNull();

    const reloaded = await CredentialStore.load(filePath);
    expect(reloaded.list()).toHaveLength(0);
  });

  it('撤销不存在的凭证返回 false', async () => {
    const store = await CredentialStore.load(filePath);
    expect(await store.revoke('missing-id')).toBe(false);
  });

  it('过期临时凭证不可认证且可被清理', async () => {
    let now = 1000;
    const store = await CredentialStore.load(filePath, { now: () => now });
    const offered = await store.offerProvisional(principal);
    now += PROVISIONAL_TTL_MS;
    expect(store.findForAuth(offered.credentialId)).toBeNull();
    await expect(store.commit(offered.credentialId)).rejects.toThrow(
      CredentialStoreError,
    );
    await store.sweepExpiredProvisionals();
    expect(store.list()).toHaveLength(0);
  });
});

describe('凭证存储严格性与原子写入', () => {
  it('写入后不残留临时文件且内容可解析', async () => {
    const store = await CredentialStore.load(filePath);
    const offered = await store.offerProvisional(principal);
    await store.commit(offered.credentialId);
    const entries = await readdir(directory);
    expect(entries.filter((name) => name.endsWith('.tmp'))).toEqual([]);
    const raw = await readFile(filePath, 'utf8');
    expect(JSON.parse(raw).version).toBe(1);
  });

  it('JSON 损坏时整体拒绝', async () => {
    await writeFile(filePath, '{not-json', 'utf8');
    await expect(CredentialStore.load(filePath)).rejects.toThrow(
      CredentialStoreError,
    );
  });

  it('字段多余时整体拒绝', async () => {
    await writeFile(
      filePath,
      JSON.stringify({
        version: 1,
        credentials: [credentialRecord({ unexpected: true })],
      }),
      'utf8',
    );
    await expect(CredentialStore.load(filePath)).rejects.toThrow(
      CredentialStoreError,
    );
  });

  it('同一主体出现多条已提交凭证时整体拒绝', async () => {
    await writeFile(
      filePath,
      JSON.stringify({
        version: 1,
        credentials: [
          credentialRecord(),
          credentialRecord({ credentialId: 'bbbbbbbb' }),
        ],
      }),
      'utf8',
    );
    await expect(CredentialStore.load(filePath)).rejects.toThrow(
      CredentialStoreError,
    );
  });

  it('临时凭证携带提交时间时整体拒绝', async () => {
    await writeFile(
      filePath,
      JSON.stringify({
        version: 1,
        credentials: [credentialRecord({ state: 'provisional' })],
      }),
      'utf8',
    );
    await expect(CredentialStore.load(filePath)).rejects.toThrow(
      CredentialStoreError,
    );
  });

  it('非法主体输入被拒绝', async () => {
    const store = await CredentialStore.load(filePath);
    await expect(
      store.offerProvisional({
        ...principal,
        verifiedOrigin: 'not a url',
      }),
    ).rejects.toThrow(CredentialStoreError);
  });
});
