/**
 * @jest-environment node
 */
/**
 * cordisCommandsBridge 用例：斜杠分发桥的官方优先/自建回落语义。
 *
 * 官方 commands 服务可达时 find/execute 交官方（scope 分层遮蔽）；
 * 官方未解析（undefined）或运行时未启动时回落自建适配器。
 */
import {
  executeCordisCommandBridge, executeCordisCommandLineBridge, findCordisCommandBridge,
} from '../services/cordisCommandsBridge';
import {
  createCordisCommandsService,
  resetCordisCommands,
  type CordisCommandDefinitionLike,
} from '../services/cordisCommandsAdapter';
import { resetDependencyMaterializeMemoForTest } from '../../pluginDependencyMaterialize';
import { disposeCordisContributions } from '../cordisContributionRegistry';

// info 运行时模块只 mock getRootCtx / getDshAgentFacade 两个读取面，桥逻辑本体真实执行
jest.mock('../cordisRuntime', () => ({
  getRootCtx: jest.fn(() => bridgeTestState.rootCtx),
}));

// info dshSessionCompat 深依赖 Electron app：门面读取面置桩
jest.mock('../services/dshSessionCompat', () => ({
  getDshAgentFacade: jest.fn(() => bridgeTestState.facade),
}));

/** 桥测试共享态（mock 工厂与用例之间传递） */
const bridgeTestState: {
  /** 官方 commands 服务（undefined = 运行时未启动/行未挂载） */
  rootCtx: Record<string, unknown> | undefined;
  /** 会话门面桩 */
  facade: Record<string, unknown> | undefined;
} = {
  rootCtx: undefined,
  facade: undefined,
};

/** 官方 commands 服务桩构造（find/execute 记录调用） */
function makeOfficialCommands(): {
  /** 服务桩 */
  service: {
    find: (agent: unknown, name: string) => unknown;
    execute: (agent: unknown, line: string, attachments: unknown[], signal: AbortSignal) => Promise<unknown>;
  };
  /** find 调用记录 */
  findCalls: Array<{ agent: unknown; name: string }>;
  /** execute 调用记录 */
  executeCalls: Array<{ agent: unknown; line: string }>;
} {
  /** find 调用记录 */
  const findCalls: Array<{ agent: unknown; name: string }> = [];
  /** execute 调用记录 */
  const executeCalls: Array<{ agent: unknown; line: string }> = [];
  /** 服务桩 */
  const service = {
    find: (agent: unknown, name: string) => {
      findCalls.push({ agent, name });
      // info 仅 compact 名命中（模拟官方 scope 遮蔽后的视图）
      return name === 'compact' ? { name: 'compact' } : undefined;
    },
    execute: async (agent: unknown, line: string) => {
      executeCalls.push({ agent, line });
      return { result: { kind: 'success', text: `ran:${line}` } };
    },
  };
  return { service, findCalls, executeCalls };
}

beforeEach(() => {
  bridgeTestState.rootCtx = undefined;
  bridgeTestState.facade = { id: 'thread-1', session: { append: () => undefined } };
  resetDependencyMaterializeMemoForTest();
});

afterEach(() => {
  resetCordisCommands();
  disposeCordisContributions();
});

describe('findCordisCommandBridge', () => {
  it('官方服务可达时优先官方 find（以门面为 scope 链源）', () => {
    /** 官方服务桩 */
    const { service, findCalls } = makeOfficialCommands();
    bridgeTestState.rootCtx = { commands: service } as unknown as Record<string, unknown>;
    expect(findCordisCommandBridge('thread-1', 'compact')).toBe(true);
    expect(findCalls).toHaveLength(1);
    expect(findCalls[0]?.name).toBe('compact');
  });

  it('官方未解析时回落自建表（同名命令不双判）', () => {
    // info 官方服务存在但 find 未命中：回落自建（自建表此时为空 → false）
    const { service } = makeOfficialCommands();
    bridgeTestState.rootCtx = { commands: service } as unknown as Record<string, unknown>;
    expect(findCordisCommandBridge('thread-1', 'absent-cmd')).toBe(false);
  });

  it('运行时未启动时直接自建表判定', () => {
    bridgeTestState.rootCtx = undefined;
    expect(findCordisCommandBridge('thread-1', 'compact')).toBe(false);
  });
});


describe('executeCordisCommandLineBridge', () => {
  it('官方受理时只报告匹配并逐字转交完整命令行与空附件', async () => {
    const execute = jest.fn(async () => ({ result: { kind: 'success', text: 'ok' } }));
    bridgeTestState.rootCtx = {
      commands: { find: () => undefined, execute },
    };
    await expect(executeCordisCommandLineBridge('thread-1', '  /compact\t原空白  '))
      .resolves.toEqual({ matched: true });
    expect(execute).toHaveBeenCalledWith(
      bridgeTestState.facade,
      '  /compact\t原空白  ',
      [],
      expect.any(AbortSignal),
    );
  });

  it('官方未匹配时复用旧 IDE 命令表并保留参数原空白', async () => {
    const legacyService = createCordisCommandsService('legacy-plugin') as {
      register: (definition: CordisCommandDefinitionLike) => () => void;
    };
    const handler = jest.fn(async () => ({ body: 'ok' }));
    legacyService.register({ name: 'legacy-cmd', description: 'legacy', execute: handler });
    bridgeTestState.rootCtx = {
      commands: { find: () => undefined, execute: async () => undefined },
    };

    await expect(executeCordisCommandLineBridge('thread-1', '/legacy-cmd  first\tsecond'))
      .resolves.toEqual({ matched: true });
    expect(handler).toHaveBeenCalledWith('  first\tsecond', undefined);
  });

  it('官方已匹配后的 handler 抛错继续向上失败，绝不回落同名旧命令', async () => {
    const legacyService = createCordisCommandsService('legacy-plugin') as {
      register: (definition: CordisCommandDefinitionLike) => () => void;
    };
    const legacyHandler = jest.fn(async () => ({ body: 'legacy' }));
    legacyService.register({ name: 'same', description: 'legacy', execute: legacyHandler });
    bridgeTestState.rootCtx = {
      commands: {
        find: () => ({ name: 'same' }),
        execute: async () => { throw new Error('official handler failed'); },
      },
    };

    await expect(executeCordisCommandLineBridge('thread-1', '/same'))
      .rejects.toThrow('official handler failed');
    expect(legacyHandler).not.toHaveBeenCalled();
  });

  it('没有官方服务时回落旧命令表，并严格按官方空白与命令名语法解析', async () => {
    const legacyService = createCordisCommandsService('legacy-plugin') as {
      register: (definition: CordisCommandDefinitionLike) => () => void;
    };
    legacyService.register({
      name: 'legacy-cmd', description: 'legacy', execute: async () => ({ body: 'ok' }),
    });
    bridgeTestState.rootCtx = undefined;

    await expect(executeCordisCommandLineBridge('thread-1', '/legacy-cmd\targ'))
      .resolves.toEqual({ matched: true });
    await expect(executeCordisCommandLineBridge('thread-1', '/Legacy-Cmd'))
      .resolves.toEqual({ matched: false });
    await expect(executeCordisCommandLineBridge('thread-1', '/legacy-cmd:arg'))
      .resolves.toEqual({ matched: false });
  });
});

describe('executeCordisCommandBridge', () => {
  it('官方 execute 以斜杠整行调用并回传正文', async () => {
    /** 官方服务桩 */
    const { service, executeCalls } = makeOfficialCommands();
    bridgeTestState.rootCtx = { commands: service } as unknown as Record<string, unknown>;
    const result = await executeCordisCommandBridge('thread-1', 'compact', 'focus code');
    expect(executeCalls).toHaveLength(1);
    expect(executeCalls[0]?.line).toBe('/compact focus code');
    expect(result?.body).toBe('ran:/compact focus code');
  });

  it('无参数时斜杠整行不带尾随空格', async () => {
    const { service, executeCalls } = makeOfficialCommands();
    bridgeTestState.rootCtx = { commands: service } as unknown as Record<string, unknown>;
    await executeCordisCommandBridge('thread-1', 'compact', '');
    expect(executeCalls[0]?.line).toBe('/compact');
  });

  it('官方 error 结果转宿主正文', async () => {
    /** 服务桩（error 结果） */
    const service = {
      find: () => ({ name: 'compact' }),
      execute: async () => ({ result: { kind: 'error', text: '压缩失败' } }),
    };
    bridgeTestState.rootCtx = { commands: service } as unknown as Record<string, unknown>;
    const result = await executeCordisCommandBridge('thread-1', 'compact', '');
    expect(result?.body).toBe('压缩失败');
  });

  it('官方 execute 抛错不回落（命令归官方语义，失败转正文）', async () => {
    /** 服务桩（handler 抛错） */
    const service = {
      find: () => ({ name: 'compact' }),
      execute: async () => {
        throw new Error('handler boom');
      },
    };
    bridgeTestState.rootCtx = { commands: service } as unknown as Record<string, unknown>;
    const result = await executeCordisCommandBridge('thread-1', 'compact', '');
    expect(result?.body).toContain('handler boom');
  });

  it('官方未解析（undefined execution）回落自建适配器并真实执行', async () => {
    // info 预置一个自建 handler 命令（旧直挂路径回滚面）；服务返回 Record<string, unknown>，测试内收窄注册面
    const legacyService = createCordisCommandsService('legacy-plugin') as {
      register: (definition: CordisCommandDefinitionLike) => () => void;
    };
    legacyService.register({
      name: 'legacy-cmd',
      description: 'legacy',
      execute: async (args: string) => ({ body: `legacy ran:${args}` }),
    });
    /** 服务桩（语法不解析 → undefined） */
    const service = {
      find: () => undefined,
      execute: async () => undefined,
    };
    bridgeTestState.rootCtx = { commands: service } as unknown as Record<string, unknown>;
    const result = await executeCordisCommandBridge('thread-1', 'legacy-cmd', 'hello');
    expect(result?.body).toBe('legacy ran:hello');
  });

  it('官方与自建均未命中时适配器抛错透传（旧语义：not found）', async () => {
    /** 服务桩（语法不解析 → undefined） */
    const service = {
      find: () => undefined,
      execute: async () => undefined,
    };
    bridgeTestState.rootCtx = { commands: service } as unknown as Record<string, unknown>;
    await expect(executeCordisCommandBridge('thread-1', 'absent', '')).rejects.toThrow('not found');
  });
});
