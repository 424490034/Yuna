/**
 * edit 回执 diff 围栏回放剥离测试：
 * 主进程在 edit 成功回执尾部附加 ```yuna-edit-diff 围栏（渲染层展示修改卡数据源），
 * 历史回放发 LLM 前必须剥离，防多轮编辑导致上下文持续膨胀。
 */
import { buildAssistantModelMessages, stripEditDiffFenceFromModelMessages } from '../chatHistoryReplayCore';

/** 构造含 edit 工具块（带 diff 围栏回执）的结构化载荷 */
const buildContent = (result: string): string =>
  JSON.stringify({
    _asyncAssistant: 1,
    v: 1,
    parts: [
      {
        type: 'tool',
        toolUseId: 'call-1',
        name: 'edit',
        args: { input: '[f.ts#A1B2]\nPUT 1.=1:\n+new' },
        result,
        success: true,
      },
    ],
  });

/** 取 tool 消息首个 tool-result 的 text 输出值 */
const toolOutputText = (content: string): string => {
  const messages = buildAssistantModelMessages(content);
  const toolMessage = messages.find((message) => message.role === 'tool');
  if (!toolMessage || typeof toolMessage.content === 'string') {
    throw new Error('tool 消息形态不符');
  }
  const blocks = toolMessage.content as Array<Record<string, unknown>>;
  const resultBlock = blocks.find((block) => block.type === 'tool-result');
  const output = resultBlock?.output as { type?: string; value?: string } | undefined;
  return output?.type === 'text' ? (output.value ?? '') : '';
};

describe('edit 回执 diff 围栏回放剥离', () => {
  it('带围栏回执：回放文本剥离 diff 围栏，正文保留', () => {
    const result = [
      'Updated f.ts (1 line, 3 chars)',
      '```yuna-edit-diff',
      'diff --git a/f.ts b/f.ts',
      '+new',
      '```',
    ].join('\n');
    const text = toolOutputText(buildContent(result));
    expect(text).toBe('Updated f.ts (1 line, 3 chars)');
    expect(text).not.toContain('yuna-edit-diff');
    expect(text).not.toContain('diff --git');
  });

  it('无围栏回执：原样回放', () => {
    const result = 'Updated f.ts (1 line)';
    expect(toolOutputText(buildContent(result))).toBe(result);
  });

  it('成功但空结果的工具回放为空 text（不冒充中断），未成功空结果仍为中断错误', () => {
    const messages = buildAssistantModelMessages(buildContent(''));
    const toolMessage = messages.find((message) => message.role === 'tool');
    if (!toolMessage || typeof toolMessage.content === 'string') {
      throw new Error('tool 消息形态不符');
    }
    const resultBlock = (toolMessage.content as Array<Record<string, unknown>>).find(
      (block) => block.type === 'tool-result',
    );
    const output = resultBlock?.output as { type?: string; value?: string } | undefined;
    expect(output).toEqual({ type: 'text', value: '' });
    // info 未成功/中断的空结果保留错误占位
    const interrupted = buildAssistantModelMessages(
      JSON.stringify({
        _asyncAssistant: 1,
        v: 1,
        parts: [
          {
            type: 'tool',
            toolUseId: 'call-int',
            name: 'read',
            args: {},
            result: '',
            success: false,
          },
        ],
      }),
    );
    const interruptedTool = interrupted.find((message) => message.role === 'tool');
    if (!interruptedTool || typeof interruptedTool.content === 'string') {
      throw new Error('中断 tool 消息形态不符');
    }
    const interruptedOutput = (
      interruptedTool.content as Array<Record<string, unknown>>
    ).find((block) => block.type === 'tool-result')?.output as
      | { type?: string; value?: string }
      | undefined;
    expect(interruptedOutput?.type).toBe('error-text');
    expect(interruptedOutput?.value).toContain('工具调用被中断');
  });

  it('仅围栏未闭合（截断形态）：剥离围栏起点后的残余', () => {
    const result = ['Updated f.ts', '```yuna-edit-diff', 'diff --git a/f.ts'].join('\n');
    const text = toolOutputText(buildContent(result));
    expect(text).toBe('Updated f.ts');
  });

  it('出站消息剥离与回放同字节（live 与 replay 前缀一致）', () => {
    const result = ['Updated f.ts (1 line)', '```yuna-edit-diff', 'diff --git a/f.ts', '+new', '```'].join('\n');
    // info live 侧工具结果（含围栏）经出站剥离
    const liveMessages = [
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'edit',
            output: { type: 'text', value: result },
          },
        ],
      },
    ] as unknown as Parameters<typeof stripEditDiffFenceFromModelMessages>[0];
    const outbound = stripEditDiffFenceFromModelMessages(liveMessages);
    const toolMessage = outbound.find((message) => message.role === 'tool');
    if (!toolMessage || typeof toolMessage.content === 'string') {
      throw new Error('tool 消息形态不符');
    }
    const blocks = toolMessage.content as Array<Record<string, unknown>>;
    const block = blocks.find((item) => item.type === 'tool-result');
    const output = block?.output as { type?: string; value?: string } | undefined;
    // info 与回放路径剥离结果逐字节一致
    expect(output?.value).toBe(toolOutputText(buildContent(result)));
  });
});
