/**
 * @jest-environment node
 */
// info 可访问性审计测试：规则命中、空树、截断与严重度排序

import {
  formatA11ySummary,
  normalizeA11yResult,
} from '../browserA11yAudit';
import type { BrowserAxNode } from '../browserAxSnapshot';

/** 构造单个 AX 节点 */
function makeNode(
  id: string,
  options: {
    /** 角色名 */
    role?: string;
    /** 可访问名称 */
    name?: string;
    /** 是否被忽略 */
    ignored?: boolean;
  } = {},
): BrowserAxNode {
  return {
    nodeId: id,
    role: { value: options.role ?? 'generic' },
    ...(options.name !== undefined ? { name: { value: options.name } } : {}),
    ...(options.ignored ? { ignored: true } : {}),
  };
}

describe('normalizeA11yResult', () => {
  it('命中缺少名称、空标题、空链接、图片缺 alt、重复 landmark', () => {
    const nodes: BrowserAxNode[] = [
      makeNode('1', { role: 'button' }),
      makeNode('2', { role: 'heading' }),
      makeNode('3', { role: 'link' }),
      makeNode('4', { role: 'img' }),
      makeNode('5', { role: 'navigation', name: '主导航' }),
      makeNode('6', { role: 'navigation', name: '主导航' }),
      makeNode('7', { role: 'button', name: '保存' }),
    ];

    const result = normalizeA11yResult({ nodes });

    expect(result.nodeCount).toBe(7);
    expect(result.issueCount).toBe(5);
    expect(result.issues.map((issue) => issue.ruleId)).toEqual(
      expect.arrayContaining([
        'interactive-missing-name',
        'empty-heading',
        'empty-link',
        'image-missing-alt',
        'duplicate-landmark',
      ]),
    );
    expect(result.severityCounts).toEqual({
      critical: 2,
      serious: 1,
      moderate: 2,
      minor: 0,
    });
    expect(result.truncated).toBe(false);
  });

  it('被辅助技术忽略的节点不产生问题', () => {
    const result = normalizeA11yResult({
      nodes: [makeNode('1', { role: 'button', ignored: true })],
    });

    expect(result.nodeCount).toBe(1);
    expect(result.issueCount).toBe(0);
    expect(result.issues).toHaveLength(0);
  });

  it('空树返回空节点与空问题', () => {
    const result = normalizeA11yResult({ nodes: [] });

    expect(result.nodeCount).toBe(0);
    expect(result.issueCount).toBe(0);
    expect(result.issues).toHaveLength(0);
    expect(result.truncated).toBe(false);
    expect(result.truncatedReasons).toHaveLength(0);
  });

  it('节点超限时截断并标记 nodes', () => {
    const nodes = Array.from({ length: 5 }, (_, index) =>
      makeNode(String(index + 1), { role: 'button', name: `按钮${index}` }),
    );

    const result = normalizeA11yResult({ nodes, maxNodes: 2 });

    expect(result.nodeCount).toBe(2);
    expect(result.nodes).toHaveLength(2);
    expect(result.truncated).toBe(true);
    expect(result.truncatedReasons).toContain('nodes');
  });

  it('问题超限时截断输出但仍统计总数', () => {
    const nodes = Array.from({ length: 3 }, (_, index) =>
      makeNode(String(index + 1), { role: 'button' }),
    );

    const result = normalizeA11yResult({ nodes, maxIssues: 1 });

    expect(result.issueCount).toBe(3);
    expect(result.issues).toHaveLength(1);
    expect(result.truncated).toBe(true);
    expect(result.truncatedReasons).toContain('issues');
  });

  it('问题按严重度降序排列（critical > serious > moderate）', () => {
    const result = normalizeA11yResult({
      nodes: [
        makeNode('1', { role: 'heading' }),
        makeNode('2', { role: 'link' }),
        makeNode('3', { role: 'button' }),
      ],
    });

    expect(result.issues.map((issue) => issue.severity)).toEqual([
      'critical',
      'serious',
      'moderate',
    ]);
  });
});

describe('formatA11ySummary', () => {
  it('输出严重度统计、Top 问题与省略提示', () => {
    const result = normalizeA11yResult({
      nodes: [
        makeNode('1', { role: 'button' }),
        makeNode('2', { role: 'heading' }),
        makeNode('3', { role: 'link' }),
        makeNode('4', { role: 'img' }),
        makeNode('5', { role: 'navigation', name: '主导航' }),
        makeNode('6', { role: 'navigation', name: '主导航' }),
      ],
    });

    const summary = formatA11ySummary(result, { maxTopIssues: 2 });

    expect(summary).toContain('Accessibility audit: 5 issue(s) across 6 node(s).');
    expect(summary).toContain('Severity: critical 2, serious 1, moderate 2, minor 0.');
    expect(summary).toContain('Top 2 issue(s):');
    expect(summary).toContain('... 3 more issue(s) omitted.');
    expect(summary).not.toContain('[truncated:');
  });

  it('空结果输出无问题提示', () => {
    const summary = formatA11ySummary(normalizeA11yResult({ nodes: [] }));

    expect(summary).toContain('Accessibility audit: 0 issue(s) across 0 node(s).');
    expect(summary).toContain('No accessibility issues found.');
  });

  it('结果截断时附截断说明', () => {
    const result = normalizeA11yResult({
      nodes: [
        makeNode('1', { role: 'button' }),
        makeNode('2', { role: 'button' }),
      ],
      maxNodes: 1,
    });

    expect(formatA11ySummary(result)).toContain('[truncated: nodes]');
  });
});
