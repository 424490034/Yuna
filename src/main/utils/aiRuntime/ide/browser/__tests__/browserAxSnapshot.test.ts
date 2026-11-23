/**
 * @jest-environment node
 */
// info AX 序列化预算测试：节点/深度/字符截断与有界输出

import {
  BROWSER_AX_DEFAULT_MAX_DEPTH,
  serializeBrowserAxTree,
  type BrowserAxNode,
} from '../browserAxSnapshot';

/** 构造单节点 */
function makeNode(
  id: string,
  options: {
    role?: string;
    name?: string;
    childIds?: string[];
    ignored?: boolean;
  } = {},
): BrowserAxNode {
  return {
    nodeId: id,
    role: { value: options.role ?? 'generic' },
    ...(options.name !== undefined ? { name: { value: options.name } } : {}),
    ...(options.childIds ? { childIds: options.childIds } : {}),
    ...(options.ignored ? { ignored: true } : {}),
  };
}

/** 构造深度为 depth 的链式节点 */
function makeChain(depth: number, nameLength = 1): BrowserAxNode[] {
  return Array.from({ length: depth }, (_, index) => {
    const id = String(index + 1);
    const hasChild = index + 1 < depth;
    return makeNode(id, {
      role: index === 0 ? 'RootWebArea' : 'group',
      name: 'n'.repeat(nameLength),
      ...(hasChild ? { childIds: [String(index + 2)] } : {}),
    });
  });
}

describe('serializeBrowserAxTree', () => {
  it('节点预算命中后停止遍历并标记 nodes', () => {
    const result = serializeBrowserAxTree(makeChain(10), { maxNodes: 3 });
    expect(result.nodeCount).toBe(3);
    expect(result.truncated).toBe(true);
    expect(result.truncatedReasons).toContain('nodes');
    expect(result.tree).toContain('truncated: nodes');
    expect(result.tree.split('\n').filter((line) => line.trim().startsWith('-'))).toHaveLength(3);
  });

  it('深度预算命中后不再递归并标记 depth', () => {
    const result = serializeBrowserAxTree(makeChain(6), { maxDepth: 2 });
    expect(result.maxDepthReached).toBe(2);
    expect(result.truncated).toBe(true);
    expect(result.truncatedReasons).toContain('depth');
    expect(result.tree).toContain('truncated: depth');
    const rendered = result.tree
      .split('\n')
      .filter((line) => line.startsWith('-') || line.startsWith('  '));
    expect(rendered).toHaveLength(3);
  });

  it('字符预算命中后输出不超过 maxChars 并标记 chars', () => {
    const nodes = makeChain(20, 200);
    const result = serializeBrowserAxTree(nodes, { maxChars: 400 });
    expect(result.truncated).toBe(true);
    expect(result.truncatedReasons).toContain('chars');
    expect(result.tree.length).toBeLessThanOrEqual(400);
    expect(result.tree).toContain('truncated: chars');
  });

  it('节点预算之外仍保留默认深度预算', () => {
    const result = serializeBrowserAxTree(makeChain(3));
    expect(result.truncated).toBe(false);
    expect(result.maxDepthReached).toBeLessThanOrEqual(BROWSER_AX_DEFAULT_MAX_DEPTH);
    expect(result.tree).toContain('RootWebArea');
  });

  it('空树回退为明确占位文本', () => {
    const result = serializeBrowserAxTree([]);
    expect(result.tree).toBe('(empty accessibility tree)');
    expect(result.truncated).toBe(false);
    expect(result.nodeCount).toBe(0);
  });

  it('超长名称按单行上限裁剪，避免独占预算', () => {
    const result = serializeBrowserAxTree([makeNode('1', { name: 'x'.repeat(5_000) })], {
      maxChars: 2_000,
    });
    expect(result.truncated).toBe(false);
    expect(result.tree.length).toBeLessThanOrEqual(2_000);
    expect(result.tree).not.toContain('x'.repeat(201));
  });
});
