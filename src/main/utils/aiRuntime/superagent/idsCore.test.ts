// info 确定性 ID 与基础类型单测：同输入必得同 id，不同切分不得碰撞

import { createTriggerId, deriveThreadKey, keyOf } from './idsCore';

describe('idsCore.keyOf', () => {
  // info 同输入必得同 id（幂等基础）
  it('同输入必得同 id', () => {
    expect(keyOf('a', 'b')).toBe(keyOf('a', 'b'));
  });

  // info 切分不同不得碰撞（避免拼接歧义）
  it('切分不同不得碰撞', () => {
    expect(keyOf('a', 'bc')).not.toBe(keyOf('ab', 'c'));
  });

  // info id 为 32 位十六进制
  it('产出 32 位十六进制', () => {
    expect(keyOf('x')).toMatch(/^[0-9a-f]{32}$/);
  });

  // info 空参数也稳定
  it('空参数稳定', () => {
    expect(keyOf()).toBe(keyOf());
  });
});

describe('idsCore.createTriggerId', () => {
  // info 同一来源同一对象同一时刻得同 id
  it('同输入同 id', () => {
    const a = createTriggerId({ source: 'github', sourceId: 'acme/web', objectId: 'pr-238', at: '10:12' });
    const b = createTriggerId({ source: 'github', sourceId: 'acme/web', objectId: 'pr-238', at: '10:12' });
    expect(a).toBe(b);
  });

  // info 对象不同则 id 不同
  it('对象不同则不同', () => {
    const a = createTriggerId({ source: 'github', sourceId: 'acme/web', objectId: 'pr-238', at: '10:12' });
    const b = createTriggerId({ source: 'github', sourceId: 'acme/web', objectId: 'pr-239', at: '10:12' });
    expect(a).not.toBe(b);
  });
});

describe('idsCore.deriveThreadKey', () => {
  // info GitHub PR
  it('GitHub PR', () => {
    expect(deriveThreadKey({ kind: 'github-pr', repo: 'acme/web', number: 238 })).toBe(
      'github:pr:acme/web:238',
    );
  });

  // info GitHub Issue
  it('GitHub Issue', () => {
    expect(deriveThreadKey({ kind: 'github-issue', repo: 'acme/web', number: 512 })).toBe(
      'github:issue:acme/web:512',
    );
  });

  // info IM 话题
  it('IM 话题', () => {
    expect(
      deriveThreadKey({ kind: 'channel', type: 'feishu', account: 'bot1', chat: 'dev', topic: '9f2a' }),
    ).toBe('channel:feishu:bot1:dev:9f2a');
  });

  // info IM 无话题退化为 chat 级
  it('IM 无话题退化 chat 级', () => {
    expect(deriveThreadKey({ kind: 'channel', type: 'qq', account: 'bot1', chat: 'g1' })).toBe(
      'channel:qq:bot1:g1',
    );
  });

  // info IDE 会话
  it('IDE 会话', () => {
    expect(deriveThreadKey({ kind: 'ide', threadId: 'th-1' })).toBe('ide:thread:th-1');
  });

  // info cron
  it('cron', () => {
    expect(deriveThreadKey({ kind: 'cron', taskId: 'daily' })).toBe('cron:daily');
  });

  // info CI 独立运行
  it('CI 独立', () => {
    expect(deriveThreadKey({ kind: 'ci', repo: 'acme/web', runId: 'r1' })).toBe('ci:acme/web:r1');
  });

  // info CI 关联 PR 时并入 PR Thread
  it('CI 关联 PR 并入 PR Thread', () => {
    expect(deriveThreadKey({ kind: 'ci', repo: 'acme/web', runId: 'r1', pr: 238 })).toBe(
      'github:pr:acme/web:238',
    );
  });

  // info threadKey 可带 nodeId 前缀（多主机扩展预留，首期恒单体）
  it('nodeId 前缀', () => {
    expect(deriveThreadKey({ kind: 'cron', taskId: 'daily' }, 'host-a')).toBe('host-a/cron:daily');
  });

  // info 确定性：同输入重算得同 key
  it('重算稳定', () => {
    const v = { kind: 'github-pr' as const, repo: 'a/b', number: 1 };
    expect(deriveThreadKey(v)).toBe(deriveThreadKey(v));
  });
});
