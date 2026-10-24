/**
 * 工作区钩子审批状态内核单测。
 */

import {
  createEmptyApprovalState,
  grantHooksApproval,
  hooksApprovalKey,
  isHooksApproved,
  normalizeWorkspaceKey,
  parseApprovalState,
  revokeHooksApproval,
  revokeWorkspaceApprovals,
} from '../hooksApprovalCore';

describe('normalizeWorkspaceKey', () => {
  it('统一分隔符、去尾斜杠并小写', () => {
    expect(normalizeWorkspaceKey('D:\\Code\\Demo\\')).toBe('d:/code/demo');
    expect(normalizeWorkspaceKey('  /home/user/proj/ ')).toBe('/home/user/proj');
  });

  it('空输入返回空串', () => {
    expect(normalizeWorkspaceKey(null)).toBe('');
    expect(normalizeWorkspaceKey('   ')).toBe('');
  });
});

describe('hooksApprovalKey', () => {
  it('同一工作区不同写法生成同键', () => {
    const left = hooksApprovalKey({ workspaceRoot: 'D:\\Work\\A', configHash: 'h1' });
    const right = hooksApprovalKey({ workspaceRoot: 'd:/work/a/', configHash: 'h1' });
    expect(left).toBe(right);
  });

  it('缺工作区或指纹返回空键', () => {
    expect(hooksApprovalKey({ workspaceRoot: null, configHash: 'h1' })).toBe('');
    expect(hooksApprovalKey({ workspaceRoot: '/w', configHash: '  ' })).toBe('');
  });
});

describe('审批状态读写', () => {
  it('授权后同配置已审批，指纹变化即失效', () => {
    const workspaceRoot = 'D:\\Work\\Proj';
    const granted = grantHooksApproval(createEmptyApprovalState(), {
      workspaceRoot,
      configHash: 'hash-a',
      hookCount: 2,
      now: 100,
    });
    expect(isHooksApproved(granted, { workspaceRoot, configHash: 'hash-a' })).toBe(true);
    expect(isHooksApproved(granted, { workspaceRoot, configHash: 'hash-b' })).toBe(false);
    expect(granted.entries[hooksApprovalKey({ workspaceRoot, configHash: 'hash-a' })].hookCount).toBe(2);
  });

  it('撤销单条与整工作区', () => {
    const workspaceRoot = '/w/proj';
    let state = grantHooksApproval(createEmptyApprovalState(), { workspaceRoot, configHash: 'h1', hookCount: 1 });
    state = grantHooksApproval(state, { workspaceRoot, configHash: 'h2', hookCount: 1 });
    const revoked = revokeHooksApproval(state, { workspaceRoot, configHash: 'h1' });
    expect(isHooksApproved(revoked, { workspaceRoot, configHash: 'h1' })).toBe(false);
    expect(isHooksApproved(revoked, { workspaceRoot, configHash: 'h2' })).toBe(true);
    const cleared = revokeWorkspaceApprovals(revoked, workspaceRoot);
    expect(isHooksApproved(cleared, { workspaceRoot, configHash: 'h2' })).toBe(false);
  });

  it('损坏文件降级为空状态并丢弃非法条目', () => {
    expect(parseApprovalState(null).entries).toEqual({});
    const parsed = parseApprovalState({
      entries: {
        bad: { workspace: '', configHash: 'x' },
        good: { workspace: 'w', configHash: 'h', approvedAt: 1, hookCount: 3 },
      },
    });
    expect(Object.keys(parsed.entries)).toEqual(['good']);
  });
});
