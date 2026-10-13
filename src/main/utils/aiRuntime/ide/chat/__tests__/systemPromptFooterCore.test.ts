/**
 * systemPromptGovernanceCore 尾部块与缓存断点测试
 */
import {
  PROJECT_CONTEXT_TAG,
  buildProjectContextFooterBlock,
  resolveSystemCacheBreakpointIndex,
} from '../systemPromptGovernanceCore';

describe('buildProjectContextFooterBlock', () => {
  it('把多个 cwd 派生段落并入唯一尾部块', () => {
    const block = buildProjectContextFooterBlock(['工作区数据', '目录指针', '工作区树']);
    expect(block).toBe(
      [`<${PROJECT_CONTEXT_TAG}>`, '工作区数据', '目录指针', '工作区树', `</${PROJECT_CONTEXT_TAG}>`].join('\n'),
    );
  });

  it('过滤空/空白段落', () => {
    const block = buildProjectContextFooterBlock([null, '  ', '仅此一段', undefined]);
    expect(block).toBe(`<${PROJECT_CONTEXT_TAG}>\n仅此一段\n</${PROJECT_CONTEXT_TAG}>`);
  });

  it('全部为空返回 null 不注入', () => {
    expect(buildProjectContextFooterBlock([])).toBeNull();
    expect(buildProjectContextFooterBlock([null, '   '])).toBeNull();
  });
});

describe('resolveSystemCacheBreakpointIndex', () => {
  it('落在首个 project-context 块之前的最后一块', () => {
    const blocks = ['指令块', '评估前言', `<${PROJECT_CONTEXT_TAG}>\nx\n</${PROJECT_CONTEXT_TAG}>`];
    expect(resolveSystemCacheBreakpointIndex(blocks)).toBe(1);
  });

  it('memories 块同样作为动态边界', () => {
    const blocks = ['指令块', '<memories>\n记忆\n</memories>'];
    expect(resolveSystemCacheBreakpointIndex(blocks)).toBe(0);
  });

  it('无动态块时落在最后一块', () => {
    expect(resolveSystemCacheBreakpointIndex(['a', 'b', 'c'])).toBe(2);
  });

  it('动态块位于首块时回落最后一块（无静态前缀）', () => {
    const blocks = [`<${PROJECT_CONTEXT_TAG}>x</${PROJECT_CONTEXT_TAG}>`, '尾部'];
    expect(resolveSystemCacheBreakpointIndex(blocks)).toBe(1);
  });

  it('空数组返回 -1', () => {
    expect(resolveSystemCacheBreakpointIndex([])).toBe(-1);
  });
});
