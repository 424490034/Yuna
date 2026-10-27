/**
 * 转录续跑核心单测：工具配对、孤立结果剔除与续跑注入段。
 */
import {
  buildTranscriptResumeContext,
  hasResumableTranscript,
  hasSeenAssistantTranscript,
  reconcileTranscriptToolPairs,
} from '../transcriptResumeCore';

describe('reconcileTranscriptToolPairs', () => {
  it('配对已完成的工具调用与结果，保留未闭合调用', () => {
    const result = reconcileTranscriptToolPairs(
      '已完成 A\n[tool] read_file {"path":"a.ts"}\n[result] read_file success=true\n[tool] edit_file {"path":"a.ts"}',
    );
    expect(result.pendingCalls.map((call) => call.name)).toEqual(['edit_file']);
    expect(result.orphanResultCount).toBe(0);
    expect(result.lines.join('\n')).toContain('[result] read_file success=true');
  });

  it('剔除没有对应调用的孤立结果', () => {
    const result = reconcileTranscriptToolPairs(
      '正文\n[result] run_command success=true\n[tool] read_file {}\n[result] read_file success=true',
    );
    expect(result.orphanResultCount).toBe(1);
    expect(result.pendingCalls).toEqual([]);
    expect(result.lines).not.toContain('[result] run_command');
  });

  it('同名多次调用按先后顺序配对', () => {
    const result = reconcileTranscriptToolPairs(
      '[tool] read_file {"path":"a"}\n[tool] read_file {"path":"b"}\n[result] read_file success=true',
    );
    expect(result.pendingCalls).toHaveLength(1);
    expect(result.pendingCalls[0].args).toContain('"b"');
  });
});

describe('buildTranscriptResumeContext', () => {
  it('缺失或空转录返回 null（调用方回退初始任务）', () => {
    expect(buildTranscriptResumeContext(null)).toBeNull();
    expect(buildTranscriptResumeContext('   ')).toBeNull();
  });

  it('包含已完成步骤与未完成调用提示', () => {
    const section = buildTranscriptResumeContext(
      '第一步完成\n[tool] read_file {"path":"a"}\n[result] read_file success=true\n[tool] edit_file {"path":"a"}',
    );
    expect(section).toContain('不要重复已完成步骤');
    expect(section).toContain('第一步完成');
    expect(section).toContain('未完成的工具调用');
    expect(section).toContain('edit_file');
  });

  it('仅有孤立结果时视为无可续跑内容', () => {
    expect(hasResumableTranscript('[result] run_command success=true')).toBe(false);
    expect(buildTranscriptResumeContext('[result] run_command success=true')).toBeNull();
  });
});

describe('hasSeenAssistantTranscript', () => {
  it('有正文（文本/思考产出）：视为见过 assistant 消息', () => {
    expect(hasSeenAssistantTranscript('正在分析目录结构')).toBe(true);
    expect(
      hasSeenAssistantTranscript('[tool] read_file {"path":"a"}\n[result] read_file success=true\n正文产出'),
    ).toBe(true);
  });

  it('仅工具簿记行（无正文）：视为未见过 assistant 消息', () => {
    expect(
      hasSeenAssistantTranscript('[tool] read_file {"path":"a"}\n[result] read_file success=true'),
    ).toBe(false);
    expect(hasSeenAssistantTranscript('[result] run_command success=true')).toBe(false);
  });

  it('空或纯空白转录：未见过 assistant 消息', () => {
    expect(hasSeenAssistantTranscript('')).toBe(false);
    expect(hasSeenAssistantTranscript('   \n  ')).toBe(false);
  });
});
