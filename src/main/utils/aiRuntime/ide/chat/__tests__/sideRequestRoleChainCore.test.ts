/**
 * sideRequestRoleChainCore 测试：候选构建、逐个尝试、失败与中止语义。
 */

import {
  DEFAULT_ROLE_CANDIDATE,
  buildRoleChainCandidates,
  runSideRequestRoleChain,
} from '../sideRequestRoleChainCore';

describe('buildRoleChainCandidates', () => {
  it('去重、跳过空值并在末尾补默认候选', () => {
    expect(buildRoleChainCandidates(['a', 'a', undefined, '  ', 'b'])).toEqual([
      'a',
      'b',
      DEFAULT_ROLE_CANDIDATE,
    ]);
    expect(buildRoleChainCandidates([])).toEqual([DEFAULT_ROLE_CANDIDATE]);
    expect(buildRoleChainCandidates([DEFAULT_ROLE_CANDIDATE])).toEqual([DEFAULT_ROLE_CANDIDATE]);
  });
});

describe('runSideRequestRoleChain', () => {
  it('首个成功即返回，跳过失败候选', async () => {
    const tried: string[] = [];
    const value = await runSideRequestRoleChain({
      candidates: ['a', 'b', 'c'],
      attempt: async (candidateId) => {
        tried.push(candidateId);
        return candidateId === 'b'
          ? { ok: true as const, value: 42 }
          : { ok: false as const, error: new Error(candidateId) };
      },
    });
    expect(value).toBe(42);
    expect(tried).toEqual(['a', 'b']);
  });

  it('全部失败时抛最后一个错误', async () => {
    await expect(
      runSideRequestRoleChain({
        candidates: ['a', 'b'],
        attempt: async (candidateId) => ({ ok: false as const, error: new Error(candidateId) }),
      }),
    ).rejects.toThrow('b');
  });

  it('中止后不再尝试下一候选', async () => {
    let aborted = false;
    const tried: string[] = [];
    await expect(
      runSideRequestRoleChain({
        candidates: ['a', 'b'],
        isAborted: () => aborted,
        attempt: async (candidateId) => {
          tried.push(candidateId);
          aborted = true;
          return { ok: false as const, error: new Error(candidateId) };
        },
      }),
    ).rejects.toThrow('a');
    expect(tried).toEqual(['a']);
  });

  it('无候选时返回 undefined', async () => {
    const value = await runSideRequestRoleChain({
      candidates: [],
      attempt: async () => ({ ok: true as const, value: 1 }),
    });
    expect(value).toBeUndefined();
  });
});
