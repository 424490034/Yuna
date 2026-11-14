/**
 * 子会话树核心单测
 * 覆盖树构建、深度上限、循环拒绝与导航。
 */
import {
  buildSubSessionTree,
  collectSubSessionDescendants,
  getSubSessionNavigation,
  SubSessionTreeError,
} from '../subSessionTreeCore';
import type { SubSessionRecord } from '../subSessionTreeTypes';

/** 构造三层子会话数据 */
function createRecords(): SubSessionRecord[] {
  return [
    { threadId: 'root', snapshotId: 'snap-root' },
    { threadId: 'child-a', parentThreadId: 'root', snapshotId: 'snap-a' },
    { threadId: 'child-b', parentThreadId: 'root' },
    { threadId: 'grand-a', parentThreadId: 'child-a', createdAt: 100 },
  ];
}

/** 捕获子会话树错误 */
function captureError(run: () => unknown): SubSessionTreeError {
  try {
    run();
  } catch (error) {
    if (error instanceof SubSessionTreeError) return error;
    throw error;
  }
  throw new Error('预期抛出 SubSessionTreeError');
}

describe('subSessionTreeCore 树构建', () => {
  it('按父子关系构建树并计算深度与子节点', () => {
    const tree = buildSubSessionTree(createRecords());

    expect(tree.roots).toEqual(['root']);
    expect(tree.maxDepth).toBe(2);
    expect(tree.nodes.root.depth).toBe(0);
    expect(tree.nodes['child-a'].depth).toBe(1);
    expect(tree.nodes['child-a'].childThreadIds).toEqual(['grand-a']);
    expect(tree.nodes['grand-a'].depth).toBe(2);
    expect(tree.nodes['grand-a'].snapshotId).toBeUndefined();
    expect(tree.nodes['child-a'].snapshotId).toBe('snap-a');
  });

  it('缺少父会话时拒绝构建', () => {
    const error = captureError(() =>
      buildSubSessionTree([{ threadId: 'orphan', parentThreadId: 'missing' }]),
    );

    expect(error.code).toBe('MISSING_PARENT');
    expect(error.threadId).toBe('orphan');
  });

  it('拒绝父子关系循环', () => {
    const error = captureError(() =>
      buildSubSessionTree([
        { threadId: 'a', parentThreadId: 'b' },
        { threadId: 'b', parentThreadId: 'a' },
      ]),
    );

    expect(error.code).toBe('CYCLE_DETECTED');
  });

  it('拒绝会话把自己当作父节点', () => {
    const error = captureError(() =>
      buildSubSessionTree([{ threadId: 'self', parentThreadId: 'self' }]),
    );

    expect(error.code).toBe('SELF_PARENT');
  });

  it('超过深度上限时拒绝构建', () => {
    const error = captureError(() =>
      buildSubSessionTree(
        [
          { threadId: 'd0' },
          { threadId: 'd1', parentThreadId: 'd0' },
          { threadId: 'd2', parentThreadId: 'd1' },
          { threadId: 'd3', parentThreadId: 'd2' },
        ],
        { maxDepth: 2 },
      ),
    );

    expect(error.code).toBe('DEPTH_EXCEEDED');
    expect(error.message).toContain('2');
  });

  it('重复会话 id 时拒绝构建', () => {
    const error = captureError(() =>
      buildSubSessionTree([{ threadId: 'same' }, { threadId: 'same' }]),
    );

    expect(error.code).toBe('DUPLICATE_THREAD');
  });
});

describe('subSessionTreeCore 导航与子树收集', () => {
  it('导航返回根路径祖先、直接子节点与兄弟会话', () => {
    const tree = buildSubSessionTree(createRecords());
    const navigation = getSubSessionNavigation(tree, 'child-a');

    expect(navigation.rootId).toBe('root');
    expect(navigation.ancestors).toEqual(['root']);
    expect(navigation.children).toEqual(['grand-a']);
    expect(navigation.siblings).toEqual(['child-b']);
  });

  it('根会话导航没有祖先与兄弟', () => {
    const tree = buildSubSessionTree(createRecords());
    const navigation = getSubSessionNavigation(tree, 'root');

    expect(navigation.ancestors).toEqual([]);
    expect(navigation.rootId).toBe('root');
    expect(navigation.siblings).toEqual([]);
  });

  it('收集后代默认不含根并保持稳定顺序', () => {
    const tree = buildSubSessionTree(createRecords());

    expect(collectSubSessionDescendants(tree, 'root')).toEqual(['child-a', 'child-b', 'grand-a']);
    expect(collectSubSessionDescendants(tree, 'grand-a')).toEqual([]);
  });

  it('导航未知会话时报告缺失', () => {
    const tree = buildSubSessionTree(createRecords());
    const error = captureError(() => getSubSessionNavigation(tree, 'nope'));

    expect(error.code).toBe('MISSING_THREAD');
  });
});
