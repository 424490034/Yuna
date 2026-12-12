/**
 * 存储覆盖层单测：借用行叠加到基础存储之上，
 * 只读/更新/禁用/刷新/用量/block 均按借用语义路由，绝不写基础存储。
 */
import { CredentialSources } from '../credentialSources';
import {
  SourcedCredentialStore,
  type OmpCredentialStore,
  type StoredOmpCredential,
} from '../sourcedCredentialStore';
import { LENT_REFRESH_SENTINEL, type CredentialSource, type SourcedCredential } from '../credentialSourceTypes';
import { lentId } from '../credentialSourceUtils';

// info 构造可控外部源
function makeSource(listed: SourcedCredential[], fetchImpl: (key: string) => Promise<SourcedCredential['credential'] | null>): CredentialSource {
  return { list: async () => listed, fetch: async (key) => fetchImpl(key), pollMs: 60_000 };
}

// info 构造基础存储（spy 全部方法）
function makeBase(seed: StoredOmpCredential[] = []): OmpCredentialStore & {
  updateAuthCredential: jest.Mock;
  deleteAuthCredential: jest.Mock;
  deleteAuthCredentials: jest.Mock;
  refreshOAuthCredential: jest.Mock;
} {
  const rows = [...seed];
  const base: OmpCredentialStore = {
    listAuthCredentials: (provider?: string) =>
      provider ? rows.filter((row) => row.provider === provider) : [...rows],
    updateAuthCredential: jest.fn((id: number, credential: StoredOmpCredential['credential']) => {
      const row = rows.find((item) => item.id === id);
      if (row) row.credential = credential;
    }),
    deleteAuthCredential: jest.fn(async (id: number) => {
      const index = rows.findIndex((item) => item.id === id);
      if (index < 0) return false;
      rows.splice(index, 1);
      return true;
    }),
    tryDisableAuthCredentialIfMatches: jest.fn(() => false),
    deleteAuthCredentials: jest.fn(async (provider: string) => {
      for (let index = rows.length - 1; index >= 0; index -= 1) {
        if (rows[index].provider === provider) rows.splice(index, 1);
      }
    }),
    refreshOAuthCredential: jest.fn(async (_provider: string, _id: number, credential: { accessToken?: string }) => ({
      accessToken: `${credential.accessToken ?? ''}-refreshed`,
      expiresAt: Date.now() + 120_000,
    })),
    coversUsage: () => true,
  };
  return base as OmpCredentialStore & {
    updateAuthCredential: jest.Mock;
    deleteAuthCredential: jest.Mock;
    deleteAuthCredentials: jest.Mock;
    refreshOAuthCredential: jest.Mock;
  };
}

describe('SourcedCredentialStore 覆盖层', () => {
  const opened: CredentialSources[] = [];

  // info 创建登记处并登记一个借用源
  async function build(listed: SourcedCredential[], seed: StoredOmpCredential[] = []): Promise<{
    sources: CredentialSources;
    base: ReturnType<typeof makeBase>;
    store: SourcedCredentialStore;
  }> {
    const sources = new CredentialSources();
    opened.push(sources);
    sources.set('p', makeSource(listed, async () => ({ accessToken: 'next', expiresAt: Date.now() + 120_000 })));
    await sources.sync();
    const base = makeBase(seed);
    return { sources, base, store: new SourcedCredentialStore(base, sources) };
  }

  afterEach(() => {
    while (opened.length > 0) opened.pop()?.close();
  });

  it('列出存储行 + 借用行', async () => {
    const { store } = await build([
      { key: 'k', credential: { accessToken: 'lent', expiresAt: Date.now() + 60_000 } },
    ]);
    const rows = store.listAuthCredentials('p');
    expect(rows.map((row) => row.credential.accessToken)).toEqual(['lent']);
  });

  it('与存储账户同身份时隐藏借用行（避免剪枝删掉存储行）', async () => {
    const identity = 'acct-1';
    const { store } = await build(
      [{ key: 'k', credential: { accessToken: 'lent', expiresAt: Date.now() + 60_000, identity } }],
      [{ id: 1, provider: 'p', credential: { accessToken: 'stored', expiresAt: Date.now() + 60_000, identity }, disabledCause: null }],
    );
    const rows = store.listAuthCredentials('p');
    expect(rows).toHaveLength(1);
    expect(rows[0].credential.accessToken).toBe('stored');
  });

  it('更新借用行不写基础存储，基础行委托基础存储', async () => {
    const { store, base, sources } = await build([
      { key: 'k', credential: { accessToken: 'lent', expiresAt: Date.now() + 60_000 } },
    ]);
    const lentRowId = sources.active('p')[0].id;
    store.updateAuthCredential(lentRowId, { accessToken: 'lent2', expiresAt: Date.now() + 90_000 });
    expect(base.updateAuthCredential).not.toHaveBeenCalled();
    expect(sources.active('p')[0].credential.refreshToken).toBe(LENT_REFRESH_SENTINEL);
    store.updateAuthCredential(1, { accessToken: 'stored2', expiresAt: 1 });
    expect(base.updateAuthCredential).toHaveBeenCalledWith(1, expect.objectContaining({ accessToken: 'stored2' }));
  });

  it('禁用借用行仅退役，不写基础存储；登出隐藏全部借用行', async () => {
    const { store, base, sources } = await build([
      { key: 'k', credential: { accessToken: 'lent', expiresAt: Date.now() + 60_000 } },
    ]);
    const lentRowId = sources.active('p')[0].id;
    await expect(store.deleteAuthCredential(lentRowId, 'logout')).resolves.toBe(true);
    expect(base.deleteAuthCredential).not.toHaveBeenCalled();
    expect(sources.active('p')).toHaveLength(0);

    await store.deleteAuthCredentials('p', 'logout');
    expect(base.deleteAuthCredentials).toHaveBeenCalledWith('p', 'logout');
  });

  it('刷新借用行回源 fetch，基础行委托基础存储', async () => {
    const { store, base, sources } = await build([
      { key: 'k', credential: { accessToken: 'lent', expiresAt: Date.now() + 60_000 } },
    ]);
    const lentRowId = sources.active('p')[0].id;
    const lentRefreshed = await store.refreshOAuthCredential('p', lentRowId, { accessToken: 'lent' });
    expect(lentRefreshed.accessToken).toBe('next');
    expect(base.refreshOAuthCredential).not.toHaveBeenCalled();
    const baseRefreshed = await store.refreshOAuthCredential('p', 1, { accessToken: 'stored' });
    expect(baseRefreshed.accessToken).toBe('stored-refreshed');
  });

  it('借用行 coversUsage=false 且永不本机铸造，基础行沿用基础存储', async () => {
    const { store } = await build([
      { key: 'k', credential: { accessToken: 'lent', expiresAt: Date.now() + 60_000 } },
    ]);
    expect(store.coversUsage('p', { accessToken: 'lent', expiresAt: 1 })).toBe(false);
    expect(store.coversUsage('p', { accessToken: 'stored', expiresAt: 1 })).toBe(true);
    const lentRowId = (await (async () => {
      return lentId('p', 'k');
    })());
    expect(store.refreshMintsLocally(lentRowId)).toBe(false);
  });

  it('setSource / removeSource 委托登记处', async () => {
    const sources = new CredentialSources();
    opened.push(sources);
    const store = new SourcedCredentialStore(makeBase(), sources);
    store.setSource('q', makeSource([{ key: 'k', credential: { accessToken: 'x', expiresAt: Date.now() + 60_000 } }], async () => null));
    await sources.sync();
    expect(sources.active('q')).toHaveLength(1);
    store.removeSource('q');
    expect(sources.active('q')).toHaveLength(0);
  });
});
