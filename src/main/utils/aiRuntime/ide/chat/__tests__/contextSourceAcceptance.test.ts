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
import {
  buildContextSourceReport,
  parsePromptSourceRecords,
  type ContextPromptSegment,
} from '../contextReportCore';
import { resolvePromptSourceSlots } from '../contextPromptSlotsCore';
import { prepareAgentUserTurn } from '../agentMessagePrepCore';
import { renderDateCwdReminderText } from '../../session/dateCwdJournalCore';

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

  it('真实装配块解析出片段槽位，报告区间与实发段文本一致', () => {
    // info 使用生产预处理生成规则与技能块，不再手写块文本
    const prep = prepareAgentUserTurn({
      userText: '普通消息',
      commands: [],
      skills: [
        {
          slug: 'tdd',
          content: '测试驱动开发步骤',
          description: '测试驱动开发',
          skillDir: 'D:/ws/.yuna/skills/tdd',
        },
      ],
      rules: [
        { relPath: 'AGENTS.md', content: 'RULE: 必须写测试', alwaysApply: true },
      ],
    });
    expect(prep.rulesSystemBlock).toContain('--- AGENTS.md ---');
    expect(prep.skillsIndexBlock).toContain('- tdd: 测试驱动开发');
    const dynamicAppend = renderDateCwdReminderText({ date: '2026-11-18', cwd: 'D:/repo' });
    const systemText = `BASE\n${prep.rulesSystemBlock}\n${prep.skillsIndexBlock}\n`;
    const segments: ContextPromptSegment[] = [
      { id: 'project', label: 'project', text: systemText, tokens: 100, section: 'system-prompt' },
      { id: 'dynamic', label: 'dynamic', text: dynamicAppend, tokens: 10, section: 'dynamic' },
    ];
    const sources = parsePromptSourceRecords({
      rulesSystemBlock: prep.rulesSystemBlock,
      skillsIndexBlock: prep.skillsIndexBlock,
      dynamicSystemAppend: dynamicAppend,
      segmentId: 'project',
      dynamicSegmentId: 'dynamic',
      countTokens: (text) => text.length,
    });
    const resolved = resolvePromptSourceSlots(segments, sources);
    const report = buildContextSourceReport({
      segments,
      sources,
      tools: [{ name: 'read_file', tokens: 40 }],
      toolsBudget: 40,
      resolved,
    });
    const instruction = report.sections
      .find((section) => section.id === 'instruction-files')
      ?.items.find((item) => item.label === 'AGENTS.md');
    const skill = report.sections
      .find((section) => section.id === 'skills')
      ?.items.find((item) => item.label === 'tdd');
    expect(instruction?.range?.segmentId).toBe('project');
    expect(skill?.range?.segmentId).toBe('project');
    if (instruction?.range && skill?.range) {
      expect(systemText.slice(instruction.range.start, instruction.range.end)).toBe(
        sources.find((source) => source.label === 'AGENTS.md')?.fragment,
      );
      expect(systemText.slice(skill.range.start, skill.range.end)).toBe(
        sources.find((source) => source.label === 'tdd')?.fragment,
      );
      expect(systemText.slice(instruction.range.start, instruction.range.end)).toContain('必须写测试');
      expect(systemText.slice(skill.range.start, skill.range.end)).toContain('测试驱动开发');
    } else {
      throw new Error('来源区间缺失');
    }
    expect(resolved.unattributedCount).toBe(0);
  });
});
