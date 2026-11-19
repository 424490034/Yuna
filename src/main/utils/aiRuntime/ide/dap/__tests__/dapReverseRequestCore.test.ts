/**
 * DAP 反向请求分发核心单测（分发、审批门、默认拒绝）
 *
 * @jest-environment node
 */

import type { DapReverseHandler } from '../dapHost';
import {
  buildDapProcessEnv,
  installDapReverseRequestHandlers,
  type DapReverseApprovalRequest,
} from '../dapReverseRequestCore';

/** 构造假宿主与处理器登记表 */
function createFakeHost(): {
  host: { onReverseRequest: (command: string, handler: DapReverseHandler) => () => void };
  handlers: Map<string, DapReverseHandler>;
} {
  const handlers = new Map<string, DapReverseHandler>();
  return {
    handlers,
    host: {
      onReverseRequest(command: string, handler: DapReverseHandler): () => void {
        handlers.set(command, handler);
        return () => handlers.delete(command);
      },
    },
  };
}

describe('buildDapProcessEnv', () => {
  it('注入非交互默认值且调用方覆盖优先', () => {
    const env = buildDapProcessEnv({ PAGER: 'less', CUSTOM_FLAG: 'on', SKIPPED: 1 });
    expect(env.PAGER).toBe('less');
    expect(env.GCM_INTERACTIVE).toBe('never');
    expect(env.GIT_SEQUENCE_EDITOR).toBe('true');
    expect(env.TERM).toBe('dumb');
    expect(env.CUSTOM_FLAG).toBe('on');
    expect('SKIPPED' in env).toBe(false);
  });
});

describe('installDapReverseRequestHandlers', () => {
  it('runInTerminal 分发到执行器并回传进程号', async () => {
    const { host, handlers } = createFakeHost();
    const approvals: DapReverseApprovalRequest[] = [];
    installDapReverseRequestHandlers({
      host,
      approve: async (request) => {
        approvals.push(request);
        return true;
      },
      runInTerminal: async () => ({ processId: 123 }),
    });
    const body = await handlers.get('runInTerminal')?.({ args: ['node', '-v'] });
    expect(body).toEqual({ processId: 123 });
    expect(approvals).toHaveLength(1);
    expect(approvals[0].action).toBe('runInTerminal');
    expect(approvals[0].summary).toContain('node');
  });

  it('startDebugging 分发到子会话执行器', async () => {
    const { host, handlers } = createFakeHost();
    const approvals: DapReverseApprovalRequest[] = [];
    const received: Array<Record<string, unknown> | undefined> = [];
    installDapReverseRequestHandlers({
      host,
      adapterId: 'dlv',
      approve: async (request) => {
        approvals.push(request);
        return true;
      },
      startDebugging: async (request) => {
        received.push(request);
        return {};
      },
    });
    const body = await handlers.get('startDebugging')?.({
      configuration: { program: 'main.py', cwd: '/work' },
    });
    expect(body).toEqual({});
    expect(received).toHaveLength(1);
    expect(approvals[0].action).toBe('startDebugging');
    expect(approvals[0].summary).toContain('dlv');
    expect(approvals[0].summary).toContain('main.py');
  });

  it('无审批回调时默认拒绝且执行器不被调用', async () => {
    const { host, handlers } = createFakeHost();
    let executed = false;
    installDapReverseRequestHandlers({
      host,
      runInTerminal: async () => {
        executed = true;
        return {};
      },
    });
    await expect(
      handlers.get('runInTerminal')?.({ args: ['node', '-v'] }),
    ).rejects.toThrow('未获用户批准');
    expect(executed).toBe(false);
  });

  it('无审批回调可配置为放行', async () => {
    const { host, handlers } = createFakeHost();
    installDapReverseRequestHandlers({
      host,
      missingApproval: 'allow',
      runInTerminal: async () => ({ processId: 7 }),
    });
    const body = await handlers.get('runInTerminal')?.({ args: ['node', '-v'] });
    expect(body).toEqual({ processId: 7 });
  });

  it('审批拒绝时执行器不被调用', async () => {
    const { host, handlers } = createFakeHost();
    let executed = false;
    installDapReverseRequestHandlers({
      host,
      approve: async () => false,
      startDebugging: async () => {
        executed = true;
        return {};
      },
    });
    await expect(
      handlers.get('startDebugging')?.({ configuration: { program: 'main.py' } }),
    ).rejects.toThrow('未获用户批准');
    expect(executed).toBe(false);
  });

  it('审批回调抛错时按拒绝处理', async () => {
    const { host, handlers } = createFakeHost();
    let executed = false;
    installDapReverseRequestHandlers({
      host,
      approve: async () => {
        throw new Error('审批链路中断');
      },
      runInTerminal: async () => {
        executed = true;
        return {};
      },
    });
    await expect(handlers.get('runInTerminal')?.({ args: ['node'] })).rejects.toThrow(
      '未获用户批准',
    );
    expect(executed).toBe(false);
  });

  it('缺少执行器时拒绝请求', async () => {
    const { host, handlers } = createFakeHost();
    installDapReverseRequestHandlers({ host, approve: async () => true });
    await expect(handlers.get('runInTerminal')?.({ args: ['node'] })).rejects.toThrow(
      '不支持',
    );
    await expect(
      handlers.get('startDebugging')?.({ configuration: { program: 'main.py' } }),
    ).rejects.toThrow('不支持');
  });

  it('runInTerminal 缺少命令时直接拒绝且不走审批', async () => {
    const { host, handlers } = createFakeHost();
    let approved = false;
    installDapReverseRequestHandlers({
      host,
      approve: async () => {
        approved = true;
        return true;
      },
      runInTerminal: async () => ({}),
    });
    await expect(handlers.get('runInTerminal')?.({})).rejects.toThrow('缺少可执行命令');
    await expect(handlers.get('runInTerminal')?.({ args: [] })).rejects.toThrow(
      '缺少可执行命令',
    );
    expect(approved).toBe(false);
  });

  it('startDebugging 缺少 program 时直接拒绝', async () => {
    const { host, handlers } = createFakeHost();
    let approved = false;
    installDapReverseRequestHandlers({
      host,
      approve: async () => {
        approved = true;
        return true;
      },
      startDebugging: async () => ({}),
    });
    await expect(handlers.get('startDebugging')?.({ configuration: {} })).rejects.toThrow(
      '缺少 program',
    );
    expect(approved).toBe(false);
  });

  it('卸载后反向请求不再分发', async () => {
    const { host, handlers } = createFakeHost();
    const dispose = installDapReverseRequestHandlers({
      host,
      approve: async () => true,
      runInTerminal: async () => ({ processId: 1 }),
    });
    expect(handlers.has('runInTerminal')).toBe(true);
    dispose();
    expect(handlers.has('runInTerminal')).toBe(false);
  });
});
