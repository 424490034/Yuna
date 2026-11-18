/**
 * 上下文来源归因验收（P10）
 *
 * 验证指令文件、技能与工具定义可读，并保证占用分解合计恒等于 usage 总量。
 */
import { describe, expect, it } from '@jest/globals';

import {
  buildThreadContextBreakdown,
  buildThreadContextSourceReport,
  clearThreadContextSnapshot,
  recordThreadContextSnapshot,
} from '../contextAttributionStore';

describe('P10 来源可读', () => {
  it('来源报告归因指令文件与工具，占用分解合计等于总量', () => {
    recordThreadContextSnapshot('thread-p10', {
      parts: { system: 100, tools: 40, rules: 30, memory: 20, history: 200, steer: 10 },
      usedTokens: 380,
      contextWindow: 2000,
      bufferTokens: 200,
      promptSources: {
        segments: [
          {
            id: 'sys',
            label: '系统',
            text: 'BASE\nRULE: 必须写测试\n',
            tokens: 100,
            section: 'system-prompt',
          },
        ],
        sources: [
          {
            id: 'agents-md',
            category: 'instruction-files',
            label: 'AGENTS.md',
            path: 'AGENTS.md',
            segmentId: 'sys',
            fragment: 'RULE: 必须写测试',
            tokens: 20,
          },
          {
            id: 'skill-tdd',
            category: 'skills',
            label: 'tdd',
            segmentId: 'sys',
            fragment: 'BASE',
            tokens: 10,
          },
        ],
        tools: [{ name: 'read_file', tokens: 40 }],
      },
    });
    try {
      const report = buildThreadContextSourceReport('thread-p10');
      expect(report).not.toBeNull();
      const byId = new Map(report!.sections.map((section) => [section.id, section]));
      expect(byId.get('instruction-files')?.items[0]).toMatchObject({
        label: 'AGENTS.md',
        path: 'AGENTS.md',
      });
      expect(byId.get('skills')?.items[0]?.label).toBe('tdd');
      expect(byId.get('tools')?.items[0]?.label).toBe('read_file');
      const attributed =
        (byId.get('instruction-files')?.tokens ?? 0) +
        (byId.get('skills')?.tokens ?? 0) +
        (byId.get('tools')?.tokens ?? 0);
      expect(attributed).toBe(70);
      expect(report!.sections.reduce((sum, section) => sum + section.tokens, 0)).toBe(140);

      const breakdown = buildThreadContextBreakdown('thread-p10');
      const total = breakdown?.categories.reduce((sum, category) => sum + category.tokens, 0);
      expect(total).toBe(380);
    } finally {
      clearThreadContextSnapshot('thread-p10');
    }
  });
});
