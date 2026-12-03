// info ACP adapter 托管测试：native no-op / 已装 no-op / 安装命令与复验 / 卸载

import { BinaryManager } from '../BinaryManager';
import type { InstalledSnapshot } from '../BinaryManager';

// info 可编程安装快照序列
function makeInstalled(sequence: InstalledSnapshot[]): (tool: string) => Promise<InstalledSnapshot> {
  let index = 0;
  return async () => {
    const value = sequence[Math.min(index, sequence.length - 1)];
    index += 1;
    return value ?? { entries: [], runnable: false };
  };
}

describe('BinaryManager · ACP adapter', () => {
  it('native 型（opencode）无 adapter，直接成功且不执行 mise', async () => {
    const runMise = jest.fn(async () => '');
    const result = await BinaryManager.installAcpAdapter('opencode', {
      inject: { runMise, getInstalled: makeInstalled([{ entries: [], runnable: false }]) },
    });
    expect(result.ok).toBe(true);
    expect(runMise).not.toHaveBeenCalled();
  });

  it('claude adapter 已装目标版本时 no-op', async () => {
    const runMise = jest.fn(async () => '');
    const result = await BinaryManager.installAcpAdapter('claude-code', {
      inject: {
        runMise,
        getInstalled: makeInstalled([
          { entries: [{ version: '0.89.1', active: true }], runnable: true },
        ]),
      },
    });
    expect(result).toMatchObject({ ok: true, version: '0.89.1' });
    expect(runMise).not.toHaveBeenCalled();
  });

  it('claude adapter 未装时按 pin 安装并复验', async () => {
    const calls: string[][] = [];
    const runMise = jest.fn(async (args: string[]) => {
      calls.push(args);
      return '';
    });
    const result = await BinaryManager.installAcpAdapter('claude-code', {
      inject: {
        runMise,
        getInstalled: makeInstalled([
          { entries: [], runnable: false },
          { entries: [{ version: '0.89.1', active: true }], runnable: true },
        ]),
        findRunningPids: async () => [],
      },
    });
    expect(result).toMatchObject({ ok: true, version: '0.89.1' });
    // info 安装命令包含精确 pin 与 node runtime
    expect(
      calls.some(
        (args) =>
          args.includes('use') &&
          args.includes('-g') &&
          args.some((arg) => arg.includes('npm:@agentclientprotocol/claude-agent-acp@0.89.1')),
      ),
    ).toBe(true);
    expect(calls.some((args) => args.includes('reshim'))).toBe(true);
  });

  it('claude adapter 安装后复验未命中返回失败', async () => {
    const result = await BinaryManager.installAcpAdapter('claude-code', {
      inject: {
        runMise: async () => '',
        getInstalled: makeInstalled([
          { entries: [], runnable: false },
          { entries: [], runnable: false },
        ]),
        findRunningPids: async () => [],
      },
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain('复验失败');
  });

  it('claude adapter 卸载执行 unuse/uninstall/reshim', async () => {
    const calls: string[][] = [];
    const result = await BinaryManager.removeAcpAdapter('claude-code', {
      inject: {
        runMise: async (args: string[]) => {
          calls.push(args);
          return '';
        },
        getInstalled: async () => ({
          entries: [{ version: '0.89.1', active: true }],
          runnable: true,
        }),
        findRunningPids: async () => [],
      },
    });
    expect(result).toEqual({ ok: true });
    expect(calls).toContainEqual(['unuse', '-g', 'npm:@agentclientprotocol/claude-agent-acp']);
    expect(calls).toContainEqual(['uninstall', '--all', 'npm:@agentclientprotocol/claude-agent-acp']);
    expect(calls).toContainEqual(['reshim']);
  });
});
