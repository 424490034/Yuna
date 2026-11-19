/**
 * @jest-environment node
 */
// info 提示来源槽位接线测试：ideChatService 无法在 jest 直接加载，
// info 接线契约走源码断言（同 stableKnowledgeSettingsWiring.test.ts 范式）
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// info ideChatService 源码（接线契约断言数据源）
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');

/** 取源码中 anchor 首次出现的下标（缺失时报错便于定位） */
function indexOfOrThrow(anchor: string): number {
  const index = chatServiceSource.indexOf(anchor);
  expect(index).toBeGreaterThanOrEqual(0);
  return index;
}

describe('提示来源片段槽位接线', () => {
  it('轮内按最终生效段解析槽位并随快照记录', () => {
    const resolveIdx = indexOfOrThrow(
      'const promptSourceResolution = resolvePromptSourceSlots(promptSegments, promptSources);',
    );
    const recordIdx = indexOfOrThrow('recordThreadContextSnapshot(threadId, {');
    expect(resolveIdx).toBeLessThan(recordIdx);
    const block = chatServiceSource.slice(recordIdx, recordIdx + 700);
    expect(block).toContain('resolved: promptSourceResolution');
  });

  it('槽位解析使用装配期解析函数（不重复实现区间扫描）', () => {
    expect(chatServiceSource).toContain("from './contextPromptSlotsCore'");
    expect(chatServiceSource).not.toContain('function resolvePromptSourceSlots(');
    expect(chatServiceSource).not.toContain('function countPromptFragment(');
  });
});
