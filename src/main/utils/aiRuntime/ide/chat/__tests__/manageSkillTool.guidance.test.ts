/**
 * manage_skill 模型可见引导契约：
 * 描述文本须覆盖 autolearn 关键口径（何时捕获、克制、隔离、复用优先），
 * 且不含品牌词与溯源词；工具名与入参 schema 保持不变。
 */
import { describe, expect, it } from '@jest/globals';

import { createManageSkillToolEntry, manageSkillInputSchema } from '../manageSkillTool';

/** 品牌词（按校验脚本的单词边界口径，避免误伤普通英文单词） */
const BANNED_BRAND = /\bOMP\b|oh-my-pi|Oh My Pi|\bcherry\b|\bclawx\b|omp:\/\/|~\/\.omp/i;

/** 溯源词 */
const BANNED_TRACE = /对齐|参照|同步自|移植自|照搬|摘自|对标|基准|原版|参考实现/;

/** 构造开启 autolearn 的工具条目 */
function makeEntry(): ReturnType<typeof createManageSkillToolEntry> {
  return createManageSkillToolEntry({ workspaceRoot: 'root', autolearnEnabled: true });
}

describe('manage_skill 模型可见引导契约', () => {
  it('描述覆盖 autolearn 关键口径', () => {
    const description = makeEntry()?.description ?? '';
    // 何时捕获：可复用的流程而非一次性事实
    expect(description).toMatch(/repeatable/i);
    // 克制捕获
    expect(description).toMatch(/sparingly/i);
    // 隔离范围：只写受管技能，不改手写技能
    expect(description).toMatch(/authored/i);
    // 复用优先：先增强已有受管技能
    expect(description).toMatch(/reuse/i);
  });

  it('描述不含品牌词与溯源词', () => {
    const description = makeEntry()?.description ?? '';
    expect(BANNED_BRAND.test(description)).toBe(false);
    expect(BANNED_TRACE.test(description)).toBe(false);
  });

  it('工具名与入参 schema 保持不变', () => {
    const entry = makeEntry();
    expect(entry?.name).toBe('manage_skill');
    // 顶层参数键固定为 action/name/description/body
    expect(Object.keys(manageSkillInputSchema.shape).sort()).toEqual([
      'action',
      'body',
      'description',
      'name',
    ]);
  });
});
