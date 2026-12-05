/**
 * planReferenceBlockCore + planReferenceBridge 单测。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildApprovedPlanReferenceBlock } from '../planReferenceBlockCore';
import {
  clearApprovedPlanReference,
  getApprovedPlanReference,
  setApprovedPlanReference,
} from '../planReferenceBridge';

describe('buildApprovedPlanReferenceBlock', () => {
  it('无参考返回空串', () => {
    expect(buildApprovedPlanReferenceBlock(null)).toBe('');
    expect(buildApprovedPlanReferenceBlock({ path: null, title: null })).toBe('');
  });

  it('含标题与路径时渲染完整段', () => {
    const text = buildApprovedPlanReferenceBlock({ path: '/repo/.yuna/plans/x.plan.md', title: '重构鉴权' });
    expect(text).toContain('<plan-reference>');
    expect(text).toContain('If it is still in progress');
    expect(text).toContain('Title: 重构鉴权');
    expect(text).toContain('Path: /repo/.yuna/plans/x.plan.md');
    expect(text).toContain('</plan-reference>');
  });

  it('仅标题时不含 Path 行', () => {
    const text = buildApprovedPlanReferenceBlock({ path: null, title: 'T' });
    expect(text).toContain('Title: T');
    expect(text).not.toContain('Path:');
  });
});

describe('planReferenceBridge', () => {
  it('写入后可读，空参考清理', () => {
    setApprovedPlanReference('t1', { path: '/p', title: 'T' });
    expect(getApprovedPlanReference('t1')).toEqual({ path: '/p', title: 'T' });
    setApprovedPlanReference('t1', null);
    expect(getApprovedPlanReference('t1')).toBeNull();
    setApprovedPlanReference('t2', { path: null, title: null });
    expect(getApprovedPlanReference('t2')).toBeNull();
    clearApprovedPlanReference('t2');
  });
});

describe('plan reference 接线契约', () => {
  it('rpc 读写批准同步桥，装配点注入项目段', () => {
    const svc = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');
    expect(svc).toContain('buildApprovedPlanReferenceBlock');
    expect(svc).toContain("pushProject('approvedPlan'");
    const rpc = readFileSync(
      join(__dirname, '..', '..', '..', '..', 'nodeServer', 'server', 'ideAsync', 'chatRpc.ts'),
      'utf8',
    );
    expect(rpc).toContain('setApprovedPlanReference');
  });
});
