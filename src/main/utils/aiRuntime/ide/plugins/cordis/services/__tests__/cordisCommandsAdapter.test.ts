/**
 * @jest-environment node
 */
// info commands 适配器测试：注册可见 / 执行回程 / 重复冲突 / 卸载回收。
import {
  createCordisCommandsService,
  disposeCordisCommands,
  executeCordisCommand,
  findCordisCommand,
  resetCordisCommands,
} from '../cordisCommandsAdapter';
import { disposeCordisContributions } from '../../cordisContributionRegistry';

afterEach(() => {
  disposeCordisContributions();
  disposeCordisCommands('demo');
  disposeCordisCommands('other');
  resetCordisCommands();
});

describe('cordisCommandsAdapter', () => {
  it('注册后全局可查且投影进贡献注册表', () => {
    const service = createCordisCommandsService('demo') as {
      register: (def: unknown) => () => void;
      list: () => unknown[];
      find: (slash: string) => unknown;
    };
    service.register({
      name: 'todo',
      title: '待办',
      description: '待办命令',
      body: '列出待办：{{args}}',
      prompt: true,
    });
    expect(service.list()).toHaveLength(1);
    expect(service.find('TODO')).toBeDefined();
    expect(findCordisCommand('todo')).toBeDefined();
  });

  it('prompt 型命令执行时展开 args', async () => {
    const service = createCordisCommandsService('demo') as { register: (def: unknown) => () => void };
    service.register({ name: 'expand', body: '执行 {{args}}', prompt: true });
    await expect(executeCordisCommand({ slash: 'expand', args: 'ABC' })).resolves.toEqual({
      body: '执行 ABC',
      asPrompt: true,
    });
  });

  it('handler 型命令执行返回结果', async () => {
    const service = createCordisCommandsService('demo') as { register: (def: unknown) => () => void };
    service.register({
      name: 'run',
      execute: async (args: string) => ({ body: `run:${args}` }),
    });
    await expect(executeCordisCommand({ slash: 'run', args: 'X' })).resolves.toEqual({ body: 'run:X' });
  });

  it('跨插件重复注册同一 slash 抛错', () => {
    const first = createCordisCommandsService('demo') as { register: (def: unknown) => () => void };
    const second = createCordisCommandsService('other') as { register: (def: unknown) => () => void };
    first.register({ name: 'shared', body: 'a' });
    expect(() => second.register({ name: 'shared', body: 'b' })).toThrow(/already registered/);
  });

  it('卸载后命令从全局表移除', () => {
    const service = createCordisCommandsService('demo') as { register: (def: unknown) => () => void };
    const off = service.register({ name: 'temp', body: 'a' });
    expect(findCordisCommand('temp')).toBeDefined();
    off();
    expect(findCordisCommand('temp')).toBeUndefined();
  });

  it('执行不属于本插件的命令抛错', async () => {
    const service = createCordisCommandsService('demo') as {
      register: (def: unknown) => () => void;
      execute: (slash: string, args?: string) => Promise<unknown>;
    };
    const other = createCordisCommandsService('other') as { register: (def: unknown) => () => void };
    other.register({ name: 'foreign', body: 'x' });
    await expect(service.execute('foreign')).rejects.toThrow(/not owned/);
  });

  it('registerFileReceiptResolver 全局单槽：重复注册抛错，disposer 与插件回收释放槽位', () => {
    const first = createCordisCommandsService('demo') as {
      registerFileReceiptResolver: (resolver: (receipt: string) => unknown) => () => void;
    };
    const second = createCordisCommandsService('other') as {
      registerFileReceiptResolver: (resolver: (receipt: string) => unknown) => () => void;
    };
    const resolver = (receipt: string): string => `resolved:${receipt}`;
    const dispose = first.registerFileReceiptResolver(resolver);
    expect(() => second.registerFileReceiptResolver((receipt) => receipt)).toThrow(
      'commands: a file receipt resolver is already registered',
    );
    dispose();
    // info 幂等：重复调用不抛错
    dispose();
    const next = second.registerFileReceiptResolver((receipt) => `next:${receipt}`);
    // info 插件回收释放本插件槽位
    disposeCordisCommands('other');
    const again = first.registerFileReceiptResolver(resolver);
    again();
    next();
  });
});
