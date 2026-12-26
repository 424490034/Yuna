// info PTC 工具模式测试：SDK 生成、模型工具面收敛、绑定执行与运行时错误回传

import { tool, type ToolSet } from 'ai';
import { z } from 'zod';
import {
  buildPtcSdkSection,
  createPtcToolMode,
  executePtcProgram,
  normalizePtcJsonSchema,
  normalizePtcToolResult,
  type PtcRuntimeLike,
} from '../ptcToolMode';

/** 构造最小工具集 */
function makeTools(): ToolSet {
  return {
    echo: tool({
      description: 'Echo text',
      inputSchema: z.object({ value: z.string().describe('Text to echo') }),
      execute: async (input: { value: string }) => `echo:${input.value}`,
    }),
  } as unknown as ToolSet;
}

describe('ptcToolMode', () => {
  it('裁剪不支持 schema 字段并保留参数描述', () => {
    const schema = normalizePtcJsonSchema({
      $schema: 'http://json-schema.org/draft-07/schema#',
      type: 'object',
      properties: { value: { type: 'string', description: '文本' } },
      required: ['value'],
      additionalProperties: false,
    });
    expect(schema).toEqual({
      type: 'object',
      properties: { value: { type: 'string', description: '文本' } },
      required: ['value'],
    });
  });

  it('官方 SDK 段包含 tools 绑定声明与 run_code 唯一入口约束', () => {
    const section = buildPtcSdkSection(makeTools());
    expect(section).toContain('run_code');
    expect(section).toContain('tools.echo');
    expect(section).toContain('value: string');
  });

  it('PTC 模式模型工具面只有 run_code', async () => {
    const mode = await createPtcToolMode({
      tools: makeTools(),
      threadId: 'thread-ptc-mode',
      runtime: null,
    });
    expect(Object.keys(mode.toolSet)).toEqual(['run_code']);
    expect(mode.sdkSection).toContain('tools.echo');
  });

  it('程序绑定执行透传工具参数并归一结果', async () => {
    const run = jest.fn(async (spec: Record<string, unknown>) => {
      const namespace = (spec.bindings as Array<{ functions: Record<string, (args: unknown) => Promise<unknown>> }>)[0];
      const value = await namespace.functions.echo({ value: 'hi' });
      return { output: [{ type: 'text' as const, text: String(value) }] };
    });
    const runtime: PtcRuntimeLike = {
      programFormat: 'scoped-repl',
      resolve: (request) => request,
      run,
    };
    const text = await executePtcProgram({
      tools: makeTools(),
      threadId: 'thread-ptc-run',
      input: { code: 'inspect(await tools.echo({ value: "hi" }))', description: 'Echo' },
      callId: 'call-1',
      runtime,
    });
    expect(text).toBe('echo:hi');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('运行时失败以分类信息返回模型', async () => {
    const runtime: PtcRuntimeLike = {
      resolve: (request) => request,
      run: async () => ({
        output: [{ type: 'text', text: 'partial' }],
        error: { kind: 'exception', message: 'boom' },
      }),
    };
    const text = await executePtcProgram({
      tools: makeTools(),
      threadId: 'thread-ptc-error',
      input: { code: 'throw new Error("boom")', description: 'Fail' },
      callId: 'call-2',
      runtime,
    });
    expect(text).toContain('run_code failed (exception): boom');
    expect(text).toContain('partial');
  });

  it('内容块结果转模型可读文本', () => {
    expect(normalizePtcToolResult({
      type: 'content',
      value: [{ type: 'text', text: 'ok' }, { type: 'media', data: 'x' }],
    })).toBe('ok\n[image result omitted in PTC text]');
  });
});
