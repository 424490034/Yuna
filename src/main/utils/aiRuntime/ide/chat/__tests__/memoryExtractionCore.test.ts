// memoryExtractionCore 测试：抽取源展开（结构化 assistant 消息 → 可读轨迹文本）
import {
  collectBaselineMemoryMessages,
  redactMemoryCandidateText,
  resolveMemoryExtractionOutcome,
  resolveMemorySourceBaseline,
  shouldAdvanceMemoryExtractionBaseline,
} from '../memoryExtractionCore';
import {
  flattenStructuredAssistantText as flattenAssistantContentForMemory,
  stringifyAgentAssistantPayload,
} from '../structuredAssistantCore';

/** 构建结构化 assistant 消息（text + tool parts） */
const buildStructured = (
  parts: Array<
    | { type: 'text'; text: string }
    | {
        type: 'tool';
        toolUseId: string;
        name: string;
        args: Record<string, unknown>;
        result: string;
        success: boolean;
        subDepth?: number;
      }
  >,
): string => stringifyAgentAssistantPayload({ _asyncAssistant: 1, v: 1, parts });

describe('flattenAssistantContentForMemory', () => {
  it('非结构化文本原样返回', () => {
    const raw = '纯文本回复';
    expect(flattenAssistantContentForMemory(raw)).toBe(raw);
  });

  it('畸形 JSON 原样返回（不抛错）', () => {
    const raw = '{"_asyncAssistant":1,"v":1,"parts":"broken"}';
    expect(flattenAssistantContentForMemory(raw)).toBe(raw);
  });

  it('text part 展开为原文', () => {
    const raw = buildStructured([{ type: 'text', text: '构建流程结论：先 build 再打包' }]);
    expect(flattenAssistantContentForMemory(raw)).toBe('构建流程结论：先 build 再打包');
  });

  it('tool part 展开为工具调用摘要行（含参数与结果裁剪）', () => {
    const raw = buildStructured([
      { type: 'text', text: '已确认' },
      {
        type: 'tool',
        toolUseId: 't1',
        name: 'read_file',
        args: { path: 'package.json' },
        result: 'A'.repeat(1000),
        success: true,
      },
    ]);
    const out = flattenAssistantContentForMemory(raw);
    expect(out).toContain('已确认');
    expect(out).toContain('[工具调用 read_file]');
    expect(out).toContain('package.json');
    expect(out).toContain('成功');
    // 结果裁剪：不包含全量 1000 字符
    expect(out.length).toBeLessThan(1000);
  });

  it('子代理嵌套轨迹（subDepth>0）跳过不展开', () => {
    const raw = buildStructured([
      {
        type: 'tool',
        toolUseId: 'sub1',
        name: 'grep',
        args: { pattern: 'x' },
        result: 'inner noise',
        success: true,
        subDepth: 1,
      },
    ]);
    expect(flattenAssistantContentForMemory(raw)).toBe('');
  });

  it('失败工具标注失败', () => {
    const raw = buildStructured([
      {
        type: 'tool',
        toolUseId: 't2',
        name: 'edit_file',
        args: { path: 'a.ts' },
        result: 'permission denied',
        success: false,
      },
    ]);
    const out = flattenAssistantContentForMemory(raw);
    expect(out).toContain('失败');
    expect(out).toContain('permission denied');
  });

  it('多 part 顺序保留（text → tool → text）', () => {
    const raw = buildStructured([
      { type: 'text', text: '第一段' },
      {
        type: 'tool',
        toolUseId: 't3',
        name: 'grep',
        args: { pattern: 'k' },
        result: 'r',
        success: true,
      },
      { type: 'text', text: '第二段' },
    ]);
    const out = flattenAssistantContentForMemory(raw);
    const i1 = out.indexOf('第一段');
    const i2 = out.indexOf('[工具调用 grep]');
    const i3 = out.indexOf('第二段');
    expect(i1).toBeGreaterThanOrEqual(0);
    expect(i1).toBeLessThan(i2);
    expect(i2).toBeLessThan(i3);
  });
});

describe('collectBaselineMemoryMessages', () => {
  it('预算优先保留最近消息；超长消息截断后不再整体挤掉全部历史', () => {
    // 展开前 JSON 噪声 900 字符；展开后仅摘要行（短）→ 更多 user 消息可进入预算
    const jsonNoise = buildStructured([
      { type: 'text', text: 'ok' },
      {
        type: 'tool',
        toolUseId: 't',
        name: 'read_file',
        args: { path: 'x' },
        result: 'B'.repeat(800),
        success: true,
      },
    ]);
    const messages = [
      { role: 'user' as const, content: '最早的偏好：喜欢简洁回复' },
      { role: 'assistant' as const, content: jsonNoise },
      { role: 'user' as const, content: '第二个问题' },
      { role: 'assistant' as const, content: jsonNoise },
      { role: 'user' as const, content: '最新结论' },
      { role: 'assistant' as const, content: jsonNoise },
    ];
    // 展开生效：JSON 原文不进入抽取源；预算内最早 user 消息可保留
    // （旧实现 JSON 噪声约 900 字符/条 × 3 已超预算，最早 user 被整条挤掉）
    const picked = collectBaselineMemoryMessages(messages, 1500);
    // 展开生效：JSON 原文不进入抽取源
    const joined = picked.map((m) => m.content).join('\n');
    expect(joined).not.toContain('"_asyncAssistant"');
    expect(joined).toContain('最早的偏好：喜欢简洁回复');
    expect(joined).toContain('最新结论');
  });
});

describe('redactMemoryCandidateText（记忆候选凭据脱敏）', () => {
  const token = 'ghp_' + 'a'.repeat(36);

  it('凭据形态命中替换为稳定命名占位符', () => {
    const out = redactMemoryCandidateText(`配置里的 token 是 ${token}，记得轮换`);
    expect(out).toBe('配置里的 token 是 <secret:GitHubToken>，记得轮换');
  });

  it('同原文跨轮恒同占位（不同上下文含同 token 亦同占位）', () => {
    expect(redactMemoryCandidateText(`A ${token}`)).toContain('<secret:GitHubToken>');
    expect(redactMemoryCandidateText(`B ${token} C`)).toContain('<secret:GitHubToken>');
  });

  it('无凭据形态时原样返回', () => {
    const raw = '普通记忆内容，无任何凭据形态';
    expect(redactMemoryCandidateText(raw)).toBe(raw);
  });
});

describe('collectBaselineMemoryMessages 抽取源脱敏', () => {
  it('抽取源中的凭据替换为占位符（provider 可见内容不含原文）', () => {
    const token = 'ghp_' + 'b'.repeat(36);
    const picked = collectBaselineMemoryMessages([
      { role: 'user', content: `帮我看看这个 key：${token}` },
      { role: 'assistant', content: '收到' },
    ]);
    const joined = picked.map((m) => m.content).join('\n');
    expect(joined).not.toContain(token);
    expect(joined).toContain('<secret:GitHubToken>');
  });
});

describe('resolveMemorySourceBaseline（fork 记忆保留起点合并）', () => {
  it('fork 保留起点高于已抽取基线时取保留起点', () => {
    expect(
      resolveMemorySourceBaseline({ extractedAt: 0, retentionStart: 2, totalMessages: 5 }),
    ).toBe(2);
  });

  it('已抽取基线更高时保持已抽取基线', () => {
    expect(
      resolveMemorySourceBaseline({ extractedAt: 3, retentionStart: 2, totalMessages: 5 }),
    ).toBe(3);
  });

  it('按消息总数收敛不越界', () => {
    expect(
      resolveMemorySourceBaseline({ extractedAt: 9, retentionStart: 7, totalMessages: 5 }),
    ).toBe(5);
  });

  it('非法/负数基线安全归零', () => {
    expect(
      resolveMemorySourceBaseline({
        extractedAt: -3,
        retentionStart: Number.NaN,
        totalMessages: 5,
      }),
    ).toBe(0);
  });
});

describe('记忆抽取结局判定与基线推进（对齐 Async runExtractionOnce）', () => {
  it('有写入或有遗忘 → success', () => {
    expect(resolveMemoryExtractionOutcome({ writtenCount: 2, forgetCount: 0 })).toBe('success');
    expect(resolveMemoryExtractionOutcome({ writtenCount: 0, forgetCount: 1 })).toBe('success');
  });

  it('零写入零遗忘 → empty（模型判定无可记）', () => {
    expect(resolveMemoryExtractionOutcome({ writtenCount: 0, forgetCount: 0 })).toBe('empty');
  });

  it('success/empty 推进基线，failed 不推进（失败下轮重抽）', () => {
    expect(shouldAdvanceMemoryExtractionBaseline('success')).toBe(true);
    expect(shouldAdvanceMemoryExtractionBaseline('empty')).toBe(true);
    expect(shouldAdvanceMemoryExtractionBaseline('failed')).toBe(false);
  });
});
