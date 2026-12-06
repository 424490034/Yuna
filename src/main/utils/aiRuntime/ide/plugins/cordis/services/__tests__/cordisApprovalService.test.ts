/**
 * @jest-environment node
 */
/**
 * cordisApprovalService 单元测试：策略判定 / 应答器链 / 宿主回落 /
 * 取消优先 / 非法返回值归一。
 */
import {
  configureCordisApprovalResolver,
  createCordisApprovalService,
  resetCordisApprovalResolver,
} from '../cordisApprovalService';

/** 构造假的 cordis 上下文（waterfall 由测试注入） */
function buildCtx(
  handler: (name: string, ...args: unknown[]) => unknown,
): { waterfall: (name: string, ...args: unknown[]) => unknown } {
  return { waterfall: (name, ...args) => handler(name, ...args) };
}

/** 构造最小请求 */
function buildRequest(overrides: Partial<{ signal: AbortSignal; session: object }> = {}): {
  agent: { session: unknown };
  toolName: string;
  signal?: AbortSignal;
} {
  return {
    agent: { session: overrides.session ?? {} },
    toolName: 'demo_tool',
    ...(overrides.signal ? { signal: overrides.signal } : {}),
  };
}

afterEach(() => {
  resetCordisApprovalResolver();
});

describe('createCordisApprovalService', () => {
  it('插件应答器认领时直接采用其结论', async () => {
    const service = createCordisApprovalService(buildCtx(async () => 'allowed-once'));
    await expect(service.request(buildRequest())).resolves.toBe('allowed-once');
  });

  it('插件应答器未认领时回落宿主审批卡', async () => {
    configureCordisApprovalResolver(() => 'rejected');
    const service = createCordisApprovalService(buildCtx(async () => undefined));
    await expect(service.request(buildRequest())).resolves.toBe('rejected');
  });

  it('无插件应答器且无宿主门时 fail-closed 为 unavailable', async () => {
    const service = createCordisApprovalService(buildCtx(async () => undefined));
    await expect(service.request(buildRequest())).resolves.toBe('unavailable');
  });

  it('never 策略不询问任何人，直接 rejected', async () => {
    const session = {};
    let asked = 0;
    const service = createCordisApprovalService(buildCtx(async () => {
      asked += 1;
      return 'allowed-once';
    }));
    service.setPolicy({ session }, 'never');
    await expect(service.request(buildRequest({ session }))).resolves.toBe('rejected');
    expect(asked).toBe(0);
  });

  it('setPolicy 记录会话覆盖，overrideOf 可读回', async () => {
    const session = {};
    const service = createCordisApprovalService(buildCtx(async () => undefined));
    service.setPolicy({ session }, 'never');
    expect(service.overrideOf(session)).toBe('never');
    expect(service.overrideOf({})).toBeUndefined();
  });

  it('非法策略值被拒绝', () => {
    const service = createCordisApprovalService(buildCtx(async () => undefined));
    expect(() => service.setPolicy({ session: {} }, 'sometimes' as 'ask')).toThrow(TypeError);
  });

  it('取消信号已中止时直接 cancelled 且不询问应答器', async () => {
    let asked = 0;
    const controller = new AbortController();
    controller.abort();
    const service = createCordisApprovalService(buildCtx(async () => {
      asked += 1;
      return 'allowed-once';
    }));
    await expect(service.request(buildRequest({ signal: controller.signal }))).resolves.toBe('cancelled');
    expect(asked).toBe(0);
  });

  it('应答期间取消优先于最终结论', async () => {
    const controller = new AbortController();
    const service = createCordisApprovalService(buildCtx(
      async () =>
        new Promise((resolve) => {
          // info 应答器晚于取消结算
          setTimeout(() => resolve('allowed-once'), 30);
        }),
    ));
    const pending = service.request(buildRequest({ signal: controller.signal }));
    controller.abort();
    await expect(pending).resolves.toBe('cancelled');
  });

  it('插件应答器抛错时回落宿主门', async () => {
    configureCordisApprovalResolver(() => 'allowed-once');
    const service = createCordisApprovalService(buildCtx(async () => {
      throw new Error('answerer boom');
    }));
    await expect(service.request(buildRequest())).resolves.toBe('allowed-once');
  });

  it('非法返回值归一为 unavailable', async () => {
    const service = createCordisApprovalService(buildCtx(async () => 'maybe'));
    await expect(service.request(buildRequest())).resolves.toBe('unavailable');
  });

  it('宿主门抛错时 fail-closed 为 unavailable', async () => {
    configureCordisApprovalResolver(() => {
      throw new Error('host boom');
    });
    const service = createCordisApprovalService(buildCtx(async () => undefined));
    await expect(service.request(buildRequest())).resolves.toBe('unavailable');
  });
});
