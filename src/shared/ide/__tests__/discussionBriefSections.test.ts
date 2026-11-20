/**
 * discussionBriefSections 单元测试（task 8：Brief 8 节解析，渲染层与主进程共用）
 *
 * @jest-environment node
 *
 * 覆盖：8 节完整解析 / 标点变体容错（。与、与空格）/ 缺节不补 / itemCount 计数 / 空/畸形输入
 */

import { parseBriefSections } from '../discussionBriefSections';

/** 8 节完整示例 markdown */
const FULL_BRIEF = [
  '## Design Brief',
  '',
  '### 1. 目标与边界（Human Frame）',
  '- 目标 A',
  '- 边界 B',
  '',
  '### 2. 根问题（Root Question）',
  '导出数据流如何保证顺序？',
  '',
  '### 3. 用户已明确（User Decisions）',
  '1. 保留进度',
  '2. 丢弃草稿',
  '',
  '### 4. 当前理解（Current Understanding）',
  '队列缓冲可保序',
  '',
  '### 5. 候选方案（Options）',
  '- 方案一',
  '- 方案二',
  '',
  '### 6. 风险与否定项（Risks & Rejected）',
  '未提取',
  '',
  '### 7. 建议与下一步（Advice & Next Steps）',
  '- 先做原型',
  '',
  '### 8. 待澄清（Open Questions）',
  '超时如何处理？',
].join('\n');

describe('parseBriefSections', () => {
  it('8 节完整解析：标题剥离序号、正文与条目数正确', () => {
    const sections = parseBriefSections(FULL_BRIEF);
    expect(sections).toHaveLength(8);
    expect(sections[0]).toMatchObject({ index: 1, title: '目标与边界（Human Frame）', body: '- 目标 A\n- 边界 B', itemCount: 2 });
    expect(sections[1]).toMatchObject({ index: 2, title: '根问题（Root Question）', itemCount: 1 });
    expect(sections[2]).toMatchObject({ index: 3, itemCount: 2 });
    expect(sections[7]).toMatchObject({ index: 8, title: '待澄清（Open Questions）', body: '超时如何处理？' });
  });

  it('标点变体容错：「### 1、」与「### 2：」与缺空格均命中', () => {
    const markdown = [
      '### 1、目标与边界',
      '内容一',
      '### 2：根问题',
      '内容二',
      '###3. 用户已明确',
      '内容三',
    ].join('\n');
    const sections = parseBriefSections(markdown);
    expect(sections.map((s) => s.index)).toEqual([1, 2, 3]);
    expect(sections[0]!.title).toBe('目标与边界');
    expect(sections[1]!.title).toBe('根问题');
    expect(sections[2]!.title).toBe('用户已明确');
  });

  it('缺节不补：只返回出现的节（调用方决定展示）', () => {
    const markdown = ['### 1. 目标与边界', '内容', '### 5. 候选方案', '- 方案'].join('\n');
    const sections = parseBriefSections(markdown);
    expect(sections.map((s) => s.index)).toEqual([1, 5]);
  });

  it('itemCount：按行拆 `- `/`1. ` 前缀计数；无条目按段落计 1；空正文计 0', () => {
    const markdown = ['### 1. 目标与边界', '', '### 2. 根问题', '- a', '- b', '1. c', '### 3. 用户已明确', '单段落', ''].join('\n');
    const sections = parseBriefSections(markdown);
    expect(sections[0]!.itemCount).toBe(0);
    expect(sections[1]!.itemCount).toBe(3);
    expect(sections[2]!.itemCount).toBe(1);
  });

  it('空串/无节标题输入返回空数组', () => {
    expect(parseBriefSections('')).toEqual([]);
    expect(parseBriefSections('没有标题的普通文本')).toEqual([]);
  });
});
