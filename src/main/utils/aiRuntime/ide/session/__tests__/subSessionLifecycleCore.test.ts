/**
 * 子会话生命周期策略单测
 * 覆盖父会话删除/归档时的级联、提升与脱离策略。
 */
import { buildSubSessionTree } from '../subSessionTreeCore';
import { applySubSessionLifecycle } from '../subSessionLifecycleCore';
import type { SubSessionRecord } from '../subSessionTreeTypes';

/** 构造三层子会话数据 */
function buildTree() {
  const records: SubSessionRecord[] = [
    { threadId: 'root' },
    { threadId: 'parent', parentThreadId: 'root' },
    { threadId: 'child', parentThreadId: 'parent' },
    { threadId: 'grand', parentThreadId: 'child' },
  ];
  return buildSubSessionTree(records);
}

describe('subSessionLifecycleCore 删除策略', () => {
  it('默认级联删除父会话与全部后代', () => {
    const result = applySubSessionLifecycle({
      tree: buildTree(),
      parentThreadId: 'parent',
      action: 'delete',
    });

    expect(result.tree.nodes.parent.status).toBe('deleted');
    expect(result.tree.nodes.child.status).toBe('deleted');
    expect(result.tree.nodes.grand.status).toBe('deleted');
    expect(result.affectedThreadIds).toEqual(['child', 'grand', 'parent']);
    expect(result.tree.nodes.root.status).toBe('active');
  });

  it('删除时可把直接子会话提升到祖父节点', () => {
    const result = applySubSessionLifecycle({
      tree: buildTree(),
      parentThreadId: 'parent',
      action: 'delete',
      childPolicy: 'reparent',
    });

    expect(result.tree.nodes.parent.status).toBe('deleted');
    expect(result.tree.nodes.child.parentThreadId).toBe('root');
    expect(result.tree.nodes.child.depth).toBe(1);
    expect(result.tree.nodes.grand.depth).toBe(2);
    expect(result.affectedThreadIds).toEqual(['child', 'parent']);
  });

  it('删除时可把直接子会话脱离为根', () => {
    const result = applySubSessionLifecycle({
      tree: buildTree(),
      parentThreadId: 'parent',
      action: 'delete',
      childPolicy: 'detach',
    });

    expect(result.tree.nodes.child.parentThreadId).toBeNull();
    expect(result.tree.nodes.child.depth).toBe(0);
    expect(result.tree.roots).toEqual(['child', 'root']);
  });
});

describe('subSessionLifecycleCore 归档策略', () => {
  it('默认级联归档父会话与全部后代', () => {
    const result = applySubSessionLifecycle({
      tree: buildTree(),
      parentThreadId: 'parent',
      action: 'archive',
    });

    expect(result.tree.nodes.parent.status).toBe('archived');
    expect(result.tree.nodes.child.status).toBe('archived');
    expect(result.tree.nodes.grand.status).toBe('archived');
  });

  it('归档时保持已删除后代的终态', () => {
    const tree = buildTree();
    const deleted = applySubSessionLifecycle({
      tree,
      parentThreadId: 'child',
      action: 'delete',
    });
    const archived = applySubSessionLifecycle({
      tree: deleted.tree,
      parentThreadId: 'parent',
      action: 'archive',
    });

    expect(archived.tree.nodes.child.status).toBe('deleted');
    expect(archived.tree.nodes.grand.status).toBe('deleted');
    expect(archived.tree.nodes.parent.status).toBe('archived');
  });

  it('归档时可直接子会话脱离并保留其状态', () => {
    const result = applySubSessionLifecycle({
      tree: buildTree(),
      parentThreadId: 'parent',
      action: 'archive',
      childPolicy: 'detach',
    });

    expect(result.tree.nodes.child.parentThreadId).toBeNull();
    expect(result.tree.nodes.child.status).toBe('active');
    expect(result.tree.nodes.grand.parentThreadId).toBe('child');
  });

  it('目标已删除时归档保持终态且不产生副作用', () => {
    const tree = buildTree();
    const deleted = applySubSessionLifecycle({
      tree,
      parentThreadId: 'parent',
      action: 'delete',
    });
    const archived = applySubSessionLifecycle({
      tree: deleted.tree,
      parentThreadId: 'parent',
      action: 'archive',
    });

    expect(archived.tree.nodes.parent.status).toBe('deleted');
    expect(archived.tree.nodes.child.status).toBe('deleted');
    expect(archived.tree.nodes.grand.status).toBe('deleted');
    expect(archived.affectedThreadIds).toEqual([]);
  });

  it('目标已删除时归档亦不复活子孙', () => {
    const tree = buildTree();
    const deleted = applySubSessionLifecycle({
      tree,
      parentThreadId: 'parent',
      action: 'delete',
      childPolicy: 'reparent',
    });
    const archived = applySubSessionLifecycle({
      tree: deleted.tree,
      parentThreadId: 'parent',
      action: 'archive',
      childPolicy: 'cascade',
    });

    expect(archived.tree.nodes.parent.status).toBe('deleted');
    expect(archived.tree.nodes.child.status).toBe('active');
    expect(archived.affectedThreadIds).toEqual([]);
  });
});
