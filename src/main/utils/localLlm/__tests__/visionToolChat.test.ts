/**
 * 视觉多模态工具循环与 JSON 兜底解析测试。
 */
import type { LocalLlmChatRequest, LocalLlmToolDefinition } from '../../../../shared/localLlm/contracts';
import { buildVisionSystemPrompt, extractFallbackToolCall, runVisionToolLoop } from '../visionToolChat';

const toolDef = (name: string): LocalLlmToolDefinition => ({
  type: 'function',
  function: { name, description: '测试工具', parameters: { type: 'object', properties: {} } },
});

describe('视觉工具循环', () => {
  it('未启用 MCP 时仅注入 Skills 并单次推理', async () => {
    const seenMessages: Array<{ role: string; content?: unknown }> = [];
    const out = await runVisionToolLoop({
      chat: async (req) => {
        seenMessages.push(...(req.messages as Array<{ role: string; content?: unknown }>));
        return { ok: true, value: { choices: [{ message: { role: 'assistant', content: '看到了' } }] } } as never;
      },
      listTools: async () => { throw new Error('不应拉取工具'); },
    }, { model: 'm', prompt: '看图', images: [], skillContents: ['按 JSON 输出'] });
    expect(out.ok).toBe(true);
    expect(out.text).toBe('看到了');
    expect(seenMessages[0]?.role).toBe('system');
    expect(String(seenMessages[0]?.content)).toContain('按 JSON 输出');
  });

  it('支持模型自动调用 MCP 工具并把工具结果回填后产出最终回答', async () => {
    const executed: Array<[string, Record<string, unknown>]> = [];
    const seenMsgs: string[] = [];
    let step = 0;
    const out = await runVisionToolLoop({
      chat: async (req) => {
        step += 1;
        seenMsgs.push(JSON.stringify(req.messages));
        if (step === 1) {
          return {
            ok: true,
            value: { choices: [{ message: { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 's1__fetch_time', arguments: '{"tz":"Asia/Shanghai"}' } }] } }] },
          } as never;
        }
        return { ok: true, value: { choices: [{ message: { role: 'assistant', content: '当前是上午十点' } }] } } as never;
      },
      listTools: async () => ({
        definitions: [toolDef('s1__fetch_time')],
        execute: async (alias, args) => { executed.push([alias, args]); return { text: '10:00', isError: false }; },
      }),
    }, { model: 'm', prompt: '现在几点', images: [], enabledServerIds: ['s1'] });
    expect(out.ok).toBe(true);
    expect(out.text).toBe('当前是上午十点');
    expect(executed).toEqual([['s1__fetch_time', { tz: 'Asia/Shanghai' }]]);
    expect(out.toolTrace.length).toBe(1);
    expect(out.toolTrace[0].ok).toBe(true);
    expect(seenMsgs[1]).toContain('"role":"tool"');
  });

  it('工具返回图片时会把图片作为多模态消息继续传给模型', async () => {
    const captured: LocalLlmChatRequest[] = [];
    let step = 0;
    const out = await runVisionToolLoop({
      chat: async (req) => {
        captured.push(req);
        step += 1;
        if (step === 1) {
          return {
            ok: true,
            value: { choices: [{ message: { role: 'assistant', tool_calls: [{ id: 'c1', type: 'function', function: { name: 't__shot', arguments: '{}' } }] } }] },
          } as never;
        }
        return { ok: true, value: { choices: [{ message: { role: 'assistant', content: '截图里是蓝色画面' } }] } } as never;
      },
      listTools: async () => ({
        definitions: [toolDef('t__shot')],
        execute: async () => ({ text: 'ok', isError: false, images: [{ dataUrl: 'data:image/png;base64,AAA', mimeType: 'image/png' }] }),
      }),
    }, { model: 'm', prompt: '截个图看看', images: [], enabledServerIds: ['t'] });
    expect(out.ok).toBe(true);
    expect(JSON.stringify(captured[1].messages)).toContain('image_url');
    expect(JSON.stringify(captured[1].messages)).toContain('data:image/png;base64,AAA');
  });

  it('启用 MCP 但工具列表为空时给出明确提示', async () => {
    const out = await runVisionToolLoop({
      chat: async () => { throw new Error('不应请求'); },
      listTools: async () => ({ definitions: [], execute: async () => ({ text: '', isError: false }) }),
    }, { model: 'm', prompt: 'hi', images: [], enabledServerIds: ['s'] });
    expect(out.ok).toBe(false);
    expect(out.error).toContain('暂无可调用工具');
  });
});

describe('本地小模型 JSON 兜底工具调用解析', () => {
  const known = new Set(['s__time']);
  it('能解析代码块中的 name/arguments JSON，未知名称拒绝', () => {
    const a = extractFallbackToolCall('```json\n{"name":"s__time","arguments":{"tz":"UTC"}}\n```', known);
    expect(a).toEqual({ name: 's__time', arguments: { tz: 'UTC' } });
    expect(extractFallbackToolCall('{"name":"unknown","arguments":{}}', known)).toBeNull();
    expect(extractFallbackToolCall('普通回答没有 JSON', known)).toBeNull();
  });

  it('构建的系统提示包含全部技能正文', () => {
    const p = buildVisionSystemPrompt(['技能A', '技能B']);
    expect(p).toContain('技能A');
    expect(p).toContain('技能B');
  });
});

describe('文本 JSON 兜底驱动的端到端工具循环', () => {
  it('小模型首轮输出纯文本 JSON 时也能执行工具并以用户消息回填真实结果', async () => {
    let step = 0;
    let secondReqText = '';
    const out = await runVisionToolLoop({
      chat: async (req) => {
        step += 1;
        if (step === 1) {
          return { ok: true, value: { choices: [{ message: { role: 'assistant', content: '{"name":"s1__read_clock","arguments":{}}' } }] } } as never;
        }
        secondReqText = JSON.stringify(req.messages);
        return { ok: true, value: { choices: [{ message: { role: 'assistant', content: '精确时间是 18:45:37' } }] } } as never;
      },
      listTools: async () => ({
        definitions: [toolDef('s1__read_clock')],
        execute: async () => ({ text: '时钟精确读数：18:45:37', isError: false }),
      }),
    }, { model: 'm', prompt: '现在精确几点', images: [], enabledServerIds: ['s1'] });
    expect(out.ok).toBe(true);
    expect(out.text).toBe('精确时间是 18:45:37');
    expect(out.toolTrace[0].name).toBe('s1__read_clock');
    expect(secondReqText).toContain('时钟精确读数：18:45:37');
    expect(secondReqText).toContain('可用外部工具清单');
  });
});
