/**
 * @jest-environment jsdom
 */
/**
 * dshWebTerminalsService 用例：基于 IDE term:* RPC 的 shell 发现、终端视图连接/输出/写入/关闭。
 */
import { createDshWebTerminalsService } from '../dshWebTerminalsService';

/** 等待微任务队列推进 */
async function flush(): Promise<void> {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

/** 安装 fake shell 并返回调用记录 */
function installFakeShell(): {
  invoke: jest.Mock;
  pushData: (id: string, data: string, seq: number) => void;
} {
  const invoke = jest.fn(async (channel: string, ...args: unknown[]) => {
    switch (channel) {
      case 'term:listBuiltinProfiles':
        return { ok: true, profiles: [{ id: 'p1', name: 'PowerShell', shell: 'pwsh.exe' }, { id: 'p2', name: 'Bash', shell: 'bash' }] };
      case 'term:sessionCreate':
        return { ok: true, session: { id: 'term-1', title: 'PowerShell' } };
      case 'term:sessionSubscribe':
        return { ok: true, slice: { content: 'welcome', seq: 1, alive: true } };
      case 'term:sessionList':
        return { ok: true, sessions: [{ id: 'term-1', title: 'PowerShell', shell: 'pwsh.exe', cwd: '/w', cols: 80, rows: 24, alive: true }] };
      default:
        return { ok: true, args };
    }
  });
  let dataListener: ((id: string, data: string, seq: number) => void) | undefined;
  (window as unknown as { yunaShell?: unknown }).yunaShell = {
    invoke,
    subscribeTerminalSessionData: (cb: (id: string, data: string, seq: number) => void) => {
      dataListener = cb;
      return () => undefined;
    },
    subscribeTerminalSessionExit: () => () => undefined,
  };
  return { invoke, pushData: (id, data, seq) => dataListener?.(id, data, seq) };
}

afterEach(() => {
  delete (window as unknown as { yunaShell?: unknown }).yunaShell;
});

describe('dshWebTerminalsService', () => {
  it('launchShells 由 term:listBuiltinProfiles 生成 shell 列表', async () => {
    installFakeShell();
    const service = createDshWebTerminalsService();
    const result = await service.launchShells('s1', new AbortController().signal);
    expect(result.shells.map((shell) => shell.path)).toEqual(['pwsh.exe', 'bash']);
    expect(result.selectedShell).toBe('pwsh.exe');
    service.selectShell('bash');
    const again = await service.launchShells('s1', new AbortController().signal);
    expect(again.selectedShell).toBe('bash');
  });

  it('view().mount 创建终端、订阅输出并可写入与关闭', async () => {
    const { invoke, pushData } = installFakeShell();
    const service = createDshWebTerminalsService();
    const view = service.view('s1', 'key-1', 'content-1');
    const unmount = view.mount();
    await flush();
    expect(invoke).toHaveBeenCalledWith('term:sessionCreate', expect.any(Object));
    expect(view.id).toBe('term-1');
    expect(view.state.getSnapshot().phase).toBe('connected');
    expect(view.state.getSnapshot().render?.frame).toMatchObject({ type: 'output', data: 'welcome' });
    pushData('term-1', 'hello', 2);
    expect(view.state.getSnapshot().render?.frame).toMatchObject({ type: 'output', data: 'hello', sequence: 2 });
    view.write('ls\r');
    expect(invoke).toHaveBeenCalledWith('term:sessionWrite', 'term-1', 'ls\r');
    view.resize(100, 30);
    expect(invoke).toHaveBeenCalledWith('term:sessionResize', 'term-1', 100, 30);
    await view.close();
    expect(invoke).toHaveBeenCalledWith('term:sessionKill', 'term-1');
    expect(view.state.getSnapshot().phase).toBe('closed');
    unmount();
  });

  it('bind / boundTerminal / isRepresented 维护 content 绑定关系', () => {
    installFakeShell();
    const service = createDshWebTerminalsService();
    service.bind('s1', 'c1', 'term-9');
    expect(service.boundTerminal('s1', 'c1')).toBe('term-9');
    expect(service.isRepresented('s1', 'term-9')).toBe(true);
    service.retainTabs([{ sessionId: 's1', tabId: 't1', contentId: 'c1' }]);
    expect(service.isRepresented('s1', 'term-9')).toBe(true);
  });
});
