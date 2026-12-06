/**
 * @jest-environment node
 */
/**
 * cordisUserQuestionService 单元测试：入参校验 / 应答器链 / 宿主回落 /
 * 无提供者 fail-loud / 取消语义。
 */
import {
  configureCordisUserQuestionAnswerer,
  CordisUserQuestionError,
  createCordisUserQuestionService,
  resetCordisUserQuestionAnswerer,
} from '../cordisUserQuestionService';
import type { CordisUserQuestionRequest } from '../cordisUserQuestionService';

/** 构造假的 cordis 上下文 */
function buildCtx(
  handler: (name: string, ...args: unknown[]) => unknown,
): { waterfall: (name: string, ...args: unknown[]) => unknown } {
  return { waterfall: (name, ...args) => handler(name, ...args) };
}

/** 构造最小提问请求 */
function buildRequest(overrides: Partial<CordisUserQuestionRequest> = {}): CordisUserQuestionRequest {
  return {
    questions: [{ id: 'q1', question: '选哪个？', options: [{ label: 'A' }, { label: 'B' }] }],
    ...overrides,
  };
}

afterEach(() => {
  resetCordisUserQuestionAnswerer();
});

describe('createCordisUserQuestionService', () => {
  it('插件应答器认领时返回其答案', async () => {
    const service = createCordisUserQuestionService(
      buildCtx(async () => ({ answers: [{ id: 'q1', selected: ['A'] }] })),
    );
    await expect(service.ask(buildRequest())).resolves.toEqual({
      answers: [{ id: 'q1', selected: ['A'] }],
    });
  });

  it('插件未认领时回落宿主问答门', async () => {
    configureCordisUserQuestionAnswerer(() => ({ answers: [{ id: 'q1', selected: ['B'] }] }));
    const service = createCordisUserQuestionService(buildCtx(async () => undefined));
    await expect(service.ask(buildRequest())).resolves.toEqual({
      answers: [{ id: 'q1', selected: ['B'] }],
    });
  });

  it('无任何应答器时报 NO_PROVIDER', async () => {
    const service = createCordisUserQuestionService(buildCtx(async () => undefined));
    await expect(service.ask(buildRequest())).rejects.toMatchObject({ code: 'NO_PROVIDER' });
  });

  it('空问题列表报 EMPTY_QUESTIONS', async () => {
    const service = createCordisUserQuestionService(buildCtx(async () => undefined));
    await expect(service.ask({ questions: [] })).rejects.toMatchObject({ code: 'EMPTY_QUESTIONS' });
  });

  it('intent 指向不存在选项时报 BAD_INTENT', async () => {
    const service = createCordisUserQuestionService(buildCtx(async () => undefined));
    await expect(
      service.ask({
        questions: [
          {
            id: 'q1',
            question: '确认计划？',
            detail: '计划正文',
            options: [{ label: '同意' }],
            intent: { kind: 'plan-review', approve: '批准' },
          },
        ],
      }),
    ).rejects.toMatchObject({ code: 'BAD_INTENT' });
  });

  it('intent 缺 detail 时报 BAD_INTENT', async () => {
    const service = createCordisUserQuestionService(buildCtx(async () => undefined));
    await expect(
      service.ask({
        questions: [
          {
            id: 'q1',
            question: '确认计划？',
            options: [{ label: '同意' }],
            intent: { kind: 'plan-review', approve: '同意' },
          },
        ],
      }),
    ).rejects.toMatchObject({ code: 'BAD_INTENT' });
  });

  it('取消信号已中止时报 ASK_ABORTED', async () => {
    const controller = new AbortController();
    controller.abort();
    const service = createCordisUserQuestionService(buildCtx(async () => undefined));
    await expect(service.ask(buildRequest({ signal: controller.signal }))).rejects.toMatchObject({
      code: 'ASK_ABORTED',
    });
  });

  it('插件应答器抛错时回落宿主门', async () => {
    configureCordisUserQuestionAnswerer(() => ({ answers: [{ id: 'q1', selected: ['A'] }] }));
    const service = createCordisUserQuestionService(buildCtx(async () => {
      throw new Error('answerer boom');
    }));
    await expect(service.ask(buildRequest())).resolves.toEqual({
      answers: [{ id: 'q1', selected: ['A'] }],
    });
  });

  it('宿主门返回非法答案时报 BAD_ANSWER', async () => {
    configureCordisUserQuestionAnswerer(() => ({ nope: true }) as unknown as { answers: [] });
    const service = createCordisUserQuestionService(buildCtx(async () => undefined));
    await expect(service.ask(buildRequest())).rejects.toMatchObject({ code: 'BAD_ANSWER' });
  });

  it('错误实例带稳定 name', () => {
    const error = new CordisUserQuestionError('boom', 'X');
    expect(error.name).toBe('CordisUserQuestionError');
    expect(error.code).toBe('X');
  });
});
