/**
 * 视觉推理运行时测试（窄接口对象直测，无强转）。
 */
import type { LocalLlmModelSummary, LocalLlmResult, LocalLlmChatCompletion } from '../../../../shared/localLlm/contracts';
import { makeVisionMcpHandlers, ensureVisionModelReady, runVisionPrompt, type VisionRuntimeService } from '../visionToolRuntime';

function fakeModel(id: string, hasMmproj = true): LocalLlmModelSummary {
  return { id, displayName: id, loadable: true, sizeBytes: 1_600_000_000, resources: { hasMmproj } } as unknown as LocalLlmModelSummary;
}

function makeService(opts: { readyAtStart?: boolean; models?: LocalLlmModelSummary[] } = {}) {
  const models = opts.models ?? [fakeModel('vision-a')];
  let ready = Boolean(opts.readyAtStart);
  let chatCalls = 0;
  const service: VisionRuntimeService = {
    getSnapshot: () => ({
      models,
      instances: ready ? [{ modelId: models[0]?.id ?? 'vision-a', state: 'ready' }] : [],
    }),
    loadInstance: async () => { ready = true; return {}; },
    refreshInstances: async () => ({}),
    getChatClient: () => ({
      chatCompletions: async () => {
        chatCalls += 1;
        const ok: LocalLlmResult<LocalLlmChatCompletion> = {
          ok: true,
          value: { choices: [{ message: { role: 'assistant', content: '回答文本' } }] } as unknown as LocalLlmChatCompletion,
        };
        return ok;
      },
    }),
  };
  return { service, getChatCalls: () => chatCalls };
}

describe('visionToolRuntime', () => {
  it('模型已加载时直接就绪无需重复加载', async () => {
    const { service } = makeService({ readyAtStart: true });
    expect(await ensureVisionModelReady(service)).toBe('vision-a');
  });

  it('未加载时自动加载视觉模型，无视觉模型时给出友好提示', async () => {
    const { service } = makeService({ readyAtStart: false });
    expect(await ensureVisionModelReady(service)).toBe('vision-a');

    const none = makeService({ models: [fakeModel('text-only', false)] });
    await expect(ensureVisionModelReady(none.service)).rejects.toThrow(/尚未部署带 mmproj/);
  });

  it('MCP 图片分析处理函数校验入参并返回文本', async () => {
    const { service, getChatCalls } = makeService({ readyAtStart: true });
    const h = makeVisionMcpHandlers(service);
    const out = await h.analyzeImage({ prompt: '描述', imageBase64: 'AAAA' });
    expect(out).toMatchObject({ modelId: 'vision-a', text: '回答文本' });
    expect(getChatCalls()).toBe(1);
    await expect(h.analyzeImage({ prompt: 'x' })).rejects.toThrow(/必须提供/);
  });

  it('runVisionPrompt 把多图组装为 image_url 片段并支持纯文字', async () => {
    let gotContent: unknown;
    const { service } = makeService({ readyAtStart: true });
    const base = service.getChatClient()!;
    const wrapped: VisionRuntimeService = {
      ...service,
      getChatClient: () => ({
        chatCompletions: (req, o) => {
          gotContent = req.messages[req.messages.length - 1].content;
          return base.chatCompletions(req, o);
        },
      }),
    };
    await runVisionPrompt(wrapped, { modelId: 'vision-a', prompt: '看图', images: [{ dataUrl: 'data:image/png;base64,AA' }] });
    expect(JSON.stringify(gotContent)).toContain('image_url');
    await runVisionPrompt(wrapped, { modelId: 'vision-a', prompt: '纯文字', images: [] });
    expect(gotContent).toBe('纯文字');
  });
});
