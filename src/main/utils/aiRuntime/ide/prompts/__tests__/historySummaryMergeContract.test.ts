/**
 * 历史摘要合并提示词：合并纪律资源契约测试
 *
 * 覆盖：合并纪律关键句存在、无内部专属标识
 */
import { join } from 'node:path';

import { scanBuiltinPromptCatalogFromDir } from '../builtinPromptCatalog';

/** 仓库内置提示词资源目录 */
const RESOURCES_ROOT = join(__dirname, '../../../../../../../resources/builtin-prompts');

/** 扫描真实资源目录并取历史摘要合并器正文 */
function readHistorySummaryMergeText(): string {
  const catalog = scanBuiltinPromptCatalogFromDir(RESOURCES_ROOT);
  return catalog.prompts.find((prompt) => prompt.key === 'runtime.historySummary.merge')?.defaultText ?? '';
}

describe('历史摘要合并器合并纪律', () => {
  it('包含新增的合并纪律关键句', () => {
    const text = readHistorySummaryMergeText();
    expect(text).toContain('按时间顺序组织进展');
    expect(text).toContain('保留全部版本并标注分歧');
    expect(text).toContain('未决提问即使本轮未再提及也必须保留');
    expect(text).toContain('只保留一条最新结论');
    expect(text).toContain('保留支撑结论的关键证据');
  });

  it('不引入内部专属标识', () => {
    const text = readHistorySummaryMergeText();
    expect(text).not.toContain('omp://');
    expect(text).not.toContain('Oh My Pi');
  });
});
