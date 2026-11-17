/**
 * /context 提示词来源分类报告单测（分类 / 去重 / 位置 / 空态 / 改写提示）
 */
import {
  buildContextSourceReport,
  formatContextPromptSourceReport,
  parsePromptSourceRecords,
  type ContextPromptSegment,
} from '../contextReportCore';
import { resolvePromptSourceSlots } from '../contextPromptSlotsCore';

/** 构造分类测试的提示词段 */
function baseSegments(): ContextPromptSegment[] {
  return [
    { id: 'static', label: 'static', text: 'BASE POLICY', tokens: 12, section: 'system-prompt' },
    {
      id: 'project',
      label: 'project',
      text: '--- AGENTS.md ---\nFollow rules\n\n- reviewer: Reviews code',
      tokens: 40,
      section: 'system-prompt',
    },
    { id: 'dynamic', label: 'dynamic', text: 'dynamic tail', tokens: 8, section: 'dynamic' },
  ];
}

describe('buildContextSourceReport', () => {
  it('输出五类来源并把指令文件与技能移出系统主体', () => {
    const report = buildContextSourceReport({
      segments: baseSegments(),
      sources: [
        {
          id: 'file-1',
          category: 'instruction-files',
          label: 'AGENTS.md',
          path: 'AGENTS.md',
          segmentId: 'project',
          fragment: '--- AGENTS.md ---\nFollow rules',
          tokens: 20,
        },
        {
          id: 'skill-1',
          category: 'skills',
          label: 'reviewer',
          segmentId: 'project',
          fragment: '- reviewer: Reviews code',
          tokens: 10,
        },
      ],
      tools: [{ name: 'read', tokens: 30 }],
    });

    expect(report.sections.map((section) => section.id)).toEqual([
      'system-prompt',
      'instruction-files',
      'skills',
      'tools',
      'dynamic',
    ]);
    const instruction = report.sections.find((section) => section.id === 'instruction-files');
    const skills = report.sections.find((section) => section.id === 'skills');
    expect(instruction?.items.map((item) => item.label)).toEqual(['AGENTS.md']);
    expect(skills?.items.map((item) => item.label)).toEqual(['reviewer']);
    expect(report.sections.find((section) => section.id === 'tools')?.tokens).toBe(30);
    expect(report.complete).toBe(true);
    expect(report.notices).toEqual([]);

    const system = report.sections.find((section) => section.id === 'system-prompt');
    const project = system?.items.find((item) => item.id === 'segment-project');
    expect(project?.tokens).toBe(10);
    expect(project?.markers).toEqual(['[→ 指令文件: AGENTS.md]', '[→ 技能: reviewer]']);
  });

  it('标注每个来源在 system 中的位置', () => {
    const report = buildContextSourceReport({
      segments: baseSegments(),
      sources: [
        {
          id: 'file-1',
          category: 'instruction-files',
          label: 'AGENTS.md',
          segmentId: 'project',
          fragment: '--- AGENTS.md ---\nFollow rules',
          tokens: 20,
        },
      ],
      tools: [],
    });
    const item = report.sections
      .find((section) => section.id === 'instruction-files')
      ?.items[0];
    expect(item?.position).toBe('system #2 (project)');

    const text = formatContextPromptSourceReport(report);
    expect(text).toContain('Prompt sources');
    expect(text).toContain('AGENTS.md · system #2 (project)：20 token');
    expect(text).toContain('[→ 指令文件: AGENTS.md]');
  });

  it('同一文件重复记录只计一次', () => {
    const report = buildContextSourceReport({
      segments: baseSegments(),
      sources: [
        {
          id: 'file-1',
          category: 'instruction-files',
          label: 'AGENTS.md',
          path: 'AGENTS.md',
          segmentId: 'project',
          fragment: '--- AGENTS.md ---\nFollow rules',
          tokens: 20,
        },
        {
          id: 'file-2',
          category: 'instruction-files',
          label: 'AGENTS.md',
          path: 'AGENTS.md',
          segmentId: 'project',
          fragment: '--- AGENTS.md ---\nFollow rules',
          tokens: 20,
        },
      ],
      tools: [],
    });
    const instruction = report.sections.find((section) => section.id === 'instruction-files');
    expect(instruction?.items).toHaveLength(1);
    expect(instruction?.tokens).toBe(20);
  });

  it('同一片段不得在两个类别各计一次', () => {
    const segments = baseSegments();
    segments[1] = { ...segments[1], text: 'shared body', tokens: 40 };
    const report = buildContextSourceReport({
      segments,
      sources: [
        {
          id: 'file-shared',
          category: 'instruction-files',
          label: 'AGENTS.md',
          segmentId: 'project',
          fragment: 'shared body',
          tokens: 20,
        },
        {
          id: 'skill-shared',
          category: 'skills',
          label: 'shared',
          segmentId: 'project',
          fragment: 'shared body',
          tokens: 20,
        },
      ],
      tools: [],
    });
    expect(report.sections.find((section) => section.id === 'instruction-files')?.items).toEqual([]);
    expect(report.sections.find((section) => section.id === 'skills')?.items).toEqual([]);
    expect(report.complete).toBe(false);
    expect(report.notices).toHaveLength(1);
    const system = report.sections.find((section) => section.id === 'system-prompt');
    expect(system?.items.find((item) => item.id === 'segment-project')?.tokens).toBe(40);
  });

  it('无技能或无指令文件时保留空分类', () => {
    const report = buildContextSourceReport({
      segments: [{ id: 'static', label: 'static', text: 'BASE', tokens: 12, section: 'system-prompt' }],
      sources: [],
      tools: [],
    });
    expect(report.sections).toHaveLength(5);
    expect(report.sections.find((section) => section.id === 'instruction-files')?.items).toEqual([]);
    expect(report.sections.find((section) => section.id === 'skills')?.items).toEqual([]);
    expect(report.sections.find((section) => section.id === 'tools')?.items).toEqual([]);
    expect(report.complete).toBe(true);
    expect(formatContextPromptSourceReport(report)).toContain('(none)');
  });

  it('来源缺失或位置变化时给出构建后改写提示', () => {
    const report = buildContextSourceReport({
      segments: baseSegments(),
      sources: [
        {
          id: 'moved',
          category: 'instruction-files',
          label: 'CLAUDE.md',
          segmentId: 'static',
          fragment: 'dynamic tail',
          tokens: 8,
        },
        {
          id: 'missing',
          category: 'skills',
          label: 'ghost',
          segmentId: 'project',
          fragment: 'not present',
          tokens: 8,
        },
      ],
      tools: [],
    });
    expect(report.complete).toBe(false);
    expect(report.notices[0]).toContain('构建后提示词被改写');
    expect(report.sections.find((section) => section.id === 'instruction-files')?.items).toEqual([]);
    expect(report.sections.find((section) => section.id === 'skills')?.items).toEqual([]);
    expect(formatContextPromptSourceReport(report)).toContain('Notes');
  });

  it('报告消费装配期槽位并透出与实发一致的区间', () => {
    const segments = baseSegments();
    const sources = [
      {
        id: 'file-1',
        category: 'instruction-files' as const,
        label: 'AGENTS.md',
        path: 'AGENTS.md',
        segmentId: 'project',
        fragment: '--- AGENTS.md ---\nFollow rules',
        tokens: 20,
      },
    ];
    const resolved = resolvePromptSourceSlots(segments, sources);
    const report = buildContextSourceReport({ segments, sources, tools: [], resolved });
    const item = report.sections
      .find((section) => section.id === 'instruction-files')
      ?.items[0];
    expect(item?.range).toEqual({
      segmentId: 'project',
      start: segments[1].text.indexOf(sources[0].fragment),
      end: segments[1].text.indexOf(sources[0].fragment) + sources[0].fragment.length,
    });
    expect(
      segments[1].text.slice(item?.range?.start, item?.range?.end),
    ).toBe(sources[0].fragment);
    expect(formatContextPromptSourceReport(report)).toContain(
      `@project[${item?.range?.start}-${item?.range?.end}]`,
    );
    expect(report.complete).toBe(true);
  });

  it('已记录槽位为权威：构建后片段文本变化不再重扫', () => {
    const segments = baseSegments();
    const recorded = [
      {
        id: 'file-1',
        category: 'instruction-files' as const,
        label: 'AGENTS.md',
        path: 'AGENTS.md',
        segmentId: 'project',
        fragment: '--- AGENTS.md ---\nFollow rules',
        tokens: 20,
      },
    ];
    const resolved = resolvePromptSourceSlots(segments, recorded);
    const report = buildContextSourceReport({
      segments,
      sources: [{ ...recorded[0], fragment: 'stale fragment text' }],
      tools: [],
      resolved,
    });
    const item = report.sections
      .find((section) => section.id === 'instruction-files')
      ?.items[0];
    expect(item?.label).toBe('AGENTS.md');
    expect(item?.tokens).toBe(20);
    expect(item?.range?.start).toBe(segments[1].text.indexOf(recorded[0].fragment));
    expect(report.complete).toBe(true);
  });

  it('跨类别合计不超过实际注入量', () => {
    const segments = baseSegments();
    const report = buildContextSourceReport({
      segments,
      sources: [
        {
          id: 'file-1',
          category: 'instruction-files',
          label: 'AGENTS.md',
          segmentId: 'project',
          fragment: '--- AGENTS.md ---\nFollow rules',
          tokens: 39,
        },
        {
          id: 'skill-1',
          category: 'skills',
          label: 'reviewer',
          segmentId: 'project',
          fragment: '- reviewer: Reviews code',
          tokens: 39,
        },
      ],
      tools: [{ name: 'read', tokens: 30 }],
      toolsBudget: 10,
    });
    const sectionTotal = report.sections.reduce((sum, section) => sum + section.tokens, 0);
    const injected = segments.reduce((sum, segment) => sum + segment.tokens, 0) + 10;
    expect(report.sections.find((section) => section.id === 'tools')?.tokens).toBe(10);
    expect(sectionTotal).toBeLessThanOrEqual(injected);
  });
});

describe('parsePromptSourceRecords', () => {
  it('解析规则文件、配置规则、技能索引与动态注入', () => {
    const sources = parsePromptSourceRecords({
      rulesSystemBlock:
        '【项目规则】（2 条）\n\n--- AGENTS.md ---\nA body\n\n--- CLAUDE.md ---\nC body',
      configuredRuleBlocks: ['#### Rule: 项目规范\n规则内容'],
      skillsIndexBlock: '【可用技能】\n- reviewer: Reviews\n- planner',
      dynamicSystemAppend:
        '#### Skill: reviewer\n\nreview desc\n\n#### Rule（路径匹配）: src/rule.md\n规则正文',
      segmentId: 'project',
      dynamicSegmentId: 'dynamic',
      countTokens: (text) => text.length,
    });

    const labels = sources.map((source) => `${source.category}/${source.label}`);
    expect(labels).toContain('instruction-files/AGENTS.md');
    expect(labels).toContain('instruction-files/CLAUDE.md');
    expect(labels).toContain('instruction-files/项目规范');
    expect(labels).toContain('skills/reviewer');
    expect(labels).toContain('skills/planner');
    expect(labels).toContain('instruction-files/src/rule.md');

    const dynamicSkill = sources.find(
      (source) => source.category === 'skills' && source.segmentId === 'dynamic',
    );
    expect(dynamicSkill?.label).toBe('reviewer');
  });
});
