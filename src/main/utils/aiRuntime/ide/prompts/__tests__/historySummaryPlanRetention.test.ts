/**
 * 历史压缩摘要提示词：已批准计划保留规则资源契约测试
 *
 * 覆盖：计划保留小节存在、权威来源与不抄全文约束、无内部专属标识
 */
import { join } from 'node:path';

import { scanBuiltinPromptCatalogFromDir } from '../builtinPromptCatalog';

/** 仓库内置提示词资源目录 */
const RESOURCES_ROOT = join(__dirname, '../../../../../../../resources/builtin-prompts');

/** 扫描真实资源目录并取历史摘要 system 提示词正文 */
function readHistorySummarySystemText(): string {
  const catalog = scanBuiltinPromptCatalogFromDir(RESOURCES_ROOT);
  return catalog.prompts.find((prompt) => prompt.key === 'runtime.historySummary.system')?.defaultText ?? '';
}

describe('历史压缩摘要已批准计划保留规则', () => {
  it('包含计划保留小节与关键约束', () => {
    const text = readHistorySummarySystemText();
    expect(text).toContain('已批准计划的保留规则');
    expect(text).toContain('计划文件路径是权威来源');
    expect(text).toContain('不要把计划全文抄进摘要');
  });

  it('不引入内部专属标识', () => {
    const text = readHistorySummarySystemText();
    expect(text).not.toContain('omp://');
  });
});
