/**
 * 借用/外部托管 OAuth 登录安全不变量单测：
 * 仅内存存活、不持有 refresh、回源重取、回源失败只临时失败不 disable、退役隐藏、block 仅内存。
 */
import { CredentialSources } from '../credentialSources';
import { createLentCredentialView } from '../lentCredentialView';
import {
  LentCredentialUnavailableError,
  LENT_REFRESH_SENTINEL,
  type CredentialSource,
  type SourcedCredential,
  type SourcedOAuthCredential,
} from '../credentialSourceTypes';
import { isLentId, lendCredential, redactForRemote } from '../credentialSourceUtils';

// info 构造一个可控外部源
function makeSource(
  list: SourcedCredential[],
  fetchImpl: (key: string) => Promise<SourcedOAuthCredential | null>,
  pollMs = 60_000,
): CredentialSource {
  return { list: async () => list, fetch: async (key) => fetchImpl(key), pollMs };
}

// info 构造一条登录
function entry(key: string, accessToken: string, expiresAt: number, identity?: string): SourcedCredential {
  return { key, credential: { accessToken, expiresAt, ...(identity ? { identity } : {}) } };
}

describe('CredentialSources 借用登录不变量', () => {
  const opened: CredentialSources[] = [];

  // info 创建并登记以便统一关闭
  function open(): CredentialSources {
    const sources = new CredentialSources();
    opened.push(sources);
    return sources;
  }

  afterEach(() => {
    while (opened.length > 0) opened.pop()?.close();
  });

  it('登记后列举出借用行，id 落在借用区间且不持有真实 refresh', async () => {
    const sources = open();
    sources.set('p', makeSource([entry('team.json', 'access-1', Date.now() + 60_000)], async () => null));
    await sources.sync();
    const active = sources.active('p');
    expect(active).toHaveLength(1);
    expect(isLentId(active[0].id)).toBe(true);
    expect(active[0].credential.refreshToken).toBe(LENT_REFRESH_SENTINEL);
    expect(sources.lends('p', 'access-1')).toBe(true);
  });

  it('回源重取返回源当前令牌', async () => {
    const sources = open();
    let current = 'access-1';
    sources.set(
      'p',
      makeSource([entry('k', 'access-1', Date.now() + 60_000)], async () => ({
        accessToken: current,
        expiresAt: Date.now() + 120_000,
      })),
    );
    await sources.sync();
    const id = sources.active('p')[0].id;
    current = 'access-2';
    const refreshed = await sources.refetch('p', id, { accessToken: 'access-1' });
    expect(refreshed.accessToken).toBe('access-2');
    expect(refreshed.refreshToken).toBe(LENT_REFRESH_SENTINEL);
  });

  it('回源令牌未更新时抛临时错误且不 disable（行仍活跃）', async () => {
    const sources = open();
    sources.set('p', makeSource([entry('k', 'same', Date.now() + 60_000)], async () => ({
      accessToken: 'same',
      expiresAt: Date.now() + 60_000,
    })));
    await sources.sync();
    const id = sources.active('p')[0].id;
    const error = await sources.refetch('p', id, { accessToken: 'same' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LentCredentialUnavailableError);
    expect((error as LentCredentialUnavailableError).definitive).toBe(false);
    expect(sources.active('p')).toHaveLength(1);
  });

  it('源停止借出（fetch 返回 null）时抛临时错误并移除该行', async () => {
    const sources = open();
    sources.set('p', makeSource([entry('k', 'a', Date.now() + 60_000)], async () => null));
    await sources.sync();
    const id = sources.active('p')[0].id;
    await expect(sources.refetch('p', id, { accessToken: 'a' })).rejects.toBeInstanceOf(LentCredentialUnavailableError);
    expect(sources.active('p')).toHaveLength(0);
  });

  it('源 fetch 抛错时抛临时错误且保留行（仅临时 block，绝不 disable）', async () => {
    const sources = open();
    sources.set('p', makeSource([entry('k', 'a', Date.now() + 60_000)], async () => {
      throw new Error('vault offline');
    }));
    await sources.sync();
    const id = sources.active('p')[0].id;
    await expect(sources.refetch('p', id, { accessToken: 'a' })).rejects.toBeInstanceOf(LentCredentialUnavailableError);
    expect(sources.active('p')).toHaveLength(1);
  });

  it('源返回过期令牌时抛临时错误', async () => {
    const sources = open();
    sources.set('p', makeSource([entry('k', 'a', Date.now() + 60_000)], async () => ({
      accessToken: 'b',
      expiresAt: Date.now() - 1,
    })));
    await sources.sync();
    const id = sources.active('p')[0].id;
    await expect(sources.refetch('p', id, { accessToken: 'a' })).rejects.toBeInstanceOf(LentCredentialUnavailableError);
  });

  it('退役后隐藏，源借出不同令牌后恢复', async () => {
    const sources = open();
    let listed = [entry('k', 'old', Date.now() + 60_000)];
    sources.set('p', { list: async () => listed, fetch: async () => null, pollMs: 60_000 });
    await sources.sync();
    const id = sources.active('p')[0].id;
    expect(sources.retire(id)).toBe(true);
    expect(sources.active('p')).toHaveLength(0);
    listed = [entry('k', 'new', Date.now() + 120_000)];
    await sources.sync();
    expect(sources.active('p')).toHaveLength(1);
    expect(sources.active('p')[0].credential.accessToken).toBe('new');
  });

  it('列举竞态保留较晚令牌，源不再列举则移除行', async () => {
    const sources = open();
    let listed = [entry('k', 'v1', Date.now() + 60_000)];
    sources.set('p', { list: async () => listed, fetch: async () => null, pollMs: 60_000 });
    await sources.sync();
    listed = [entry('k', 'v2', Date.now() + 120_000)];
    await sources.sync();
    expect(sources.active('p')[0].credential.accessToken).toBe('v2');
    listed = [];
    await sources.sync();
    expect(sources.active('p')).toHaveLength(0);
  });

  it('block 仅存内存，可读可清', () => {
    const sources = open();
    const until = Date.now() + 60_000;
    sources.upsertBlock({ credentialId: 42, providerKey: 'pk', blockScope: 's', blockedUntilMs: until });
    expect(sources.block(42, 'pk', 's')).toBe(until);
    expect(sources.blockScopes(42, 'pk').get('s')).toBe(until);
    expect(sources.listBlocks([42])).toHaveLength(1);
    sources.deleteBlock(42, 'pk', 's');
    expect(sources.block(42, 'pk', 's')).toBeUndefined();
    expect(sources.listBlocks([42])).toHaveLength(0);
  });

  it('同步视图取未退役且未过期的借用凭据', async () => {
    const sources = open();
    sources.set('p', makeSource([entry('k', 'live', Date.now() + 60_000)], async () => null));
    await sources.sync();
    const view = createLentCredentialView(sources);
    expect(view.resolve('p')?.accessToken).toBe('live');
    expect(view.resolve('p', Date.now() + 120_000)).toBeUndefined();
  });

  it('lendCredential 抛弃无令牌/无有效期凭据', () => {
    expect(lendCredential({ accessToken: '', expiresAt: Date.now() })).toBeUndefined();
    expect(lendCredential({ accessToken: 'a' })).toBeUndefined();
    expect(lendCredential({ accessToken: 'a', expiresAt: 1 })?.accessToken).toBe('a');
  });

  it('redactForRemote 剔除 refresh / DPoP / Kiro 私钥', () => {
    const redacted = redactForRemote({
      accessToken: 'a',
      expiresAt: 1,
      refreshToken: 'r',
      dpopKey: 'd',
      kiroClientSecret: 'k',
    } as SourcedOAuthCredential);
    expect(redacted).toEqual({ accessToken: 'a', expiresAt: 1 });
  });
});
