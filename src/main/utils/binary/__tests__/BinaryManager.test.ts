// src/main/utils/binary/__tests__/BinaryManager.test.ts
import { BinaryManager } from '../BinaryManager';
import { BinaryPreferenceStore } from '../../nodeServer/store/ai/binaryPreference';
import { MISE_NODE_VERSION } from '../binaryEnv';
import { findRunningPids } from '../processLock';

// info 测试隔离：进程占用检测默认 mock 为未运行（避免依赖测试机真实进程）；占用场景用例内定向覆盖
jest.mock('../processLock', () => ({
  findRunningPids: jest.fn(async () => [] as number[]),
}));

// info 测试隔离：node runtime 存在性探测走真实文件系统（开发机可能已装 mise node 致 shell-out 前置分支短路），恒定视为缺失
jest.mock('node:fs', () => ({ existsSync: () => false }));

// info 测试隔离：createRequire 替换为可编程 resolve（requiredPeer 校验链路）；
// info 默认抛错 = host 缺失 fail-open，用例内经 __setPeerResolve 定向配置
jest.mock('node:module', () => {
  const state = {
    impl: (request: string): string => {
      throw new Error(`Cannot find module '${request}'`);
    },
  };
  return {
    __setPeerResolve: (fn: (request: string) => string) => {
      state.impl = fn;
    },
    createRequire: () => ({
      resolve: (request: string) => state.impl(request),
    }),
  };
});

// info 测试隔离：better-sqlite3 原生模块按 Electron ABI 编译，系统 Node 下 jest 无法加载（NODE_MODULE_VERSION 失配）。
// info 直接以内存实现替换 BinaryPreferenceStore（BinaryManager 仅消费 customTools 读写），绕开 SQLite 依赖链。
jest.mock('../../nodeServer/store/ai/binaryPreference', () => {
  let customTools: unknown[] = [];
  return {
    BinaryPreferenceStore: {
      getCustomTools: async () => [...customTools],
      setCustomTools: async (tools: unknown[]) => {
        customTools = [...tools];
      },
      getToolStates: async () => ({}),
      setToolState: async () => undefined,
    },
  };
});

describe('BinaryManager', () => {
  it('getToolDefinitions 返回 preset 并集自定义工具', async () => {
    await BinaryPreferenceStore.setCustomTools([
      { name: 'my-cli', tool: 'npm:my-cli' },
    ]);
    const defs = await BinaryManager.getToolDefinitions();
    const names = defs.map((d) => d.name);
    expect(names).toContain('claude-code');
    expect(names).toContain('my-cli');
  });

  it('自定义工具名称与 preset id 冲突时被拒绝', async () => {
    await expect(
      BinaryManager.addCustomTool({ name: 'claude-code', tool: 'npm:x' }),
    ).rejects.toThrow(/冲突|已存在/);
  });

  it('自定义工具非法 recipe（含空格）被 validateBinaryToolDefinition 拒绝', async () => {
    await expect(
      BinaryManager.addCustomTool({ name: 'bad tool', tool: 'npm:x' }),
    ).rejects.toThrow();
  });

  it('installTool 已 applied 且无 target → no-op 成功', async () => {
    const inject = {
      getInstalled: async () => ({ entries: [{ version: '1.2.3', active: true }], runnable: true }),
      runMise: async () => '',
    };
    const result = await BinaryManager.installTool('claude-code', { inject });
    expect(result.ok).toBe(true);
  });

  it('installTool applied 但 target 不同 → 定向安装并验证', async () => {
    const miseCalls: string[][] = [];
    let snapshotCount = 0;
    const inject = {
      // info 首次快照为旧版本 1.2.3（触发定向安装分支）；安装后复验为新版本 2.0.0（命中 requested）
      getInstalled: async () => {
        snapshotCount += 1;
        return snapshotCount === 1
          ? { entries: [{ version: '1.2.3', active: true }], runnable: true }
          : { entries: [{ version: '2.0.0', active: true }], runnable: true };
      },
      runMise: async (args: string[]) => {
        miseCalls.push(args);
        return '';
      },
      // info claude-code 为 npmNativeBinary preset：注入 no-op 补装（默认走真实补装会查真实 mise 环境）
      patchNativeBinary: async () => undefined,
    };
    const result = await BinaryManager.installTool('claude-code', { targetVersion: '2.0.0', inject });
    expect(result.ok).toBe(true);
    expect(miseCalls.some((args) => args.includes('use'))).toBe(true);
  });

  it('installTool 定向安装后回传二进制自报版本（原生二进制被替换时标记不符）', async () => {
    let snapshotCount = 0;
    const inject = {
      getInstalled: async () => {
        snapshotCount += 1;
        return snapshotCount === 1
          ? { entries: [{ version: '1.2.3', active: true }], runnable: true }
          : { entries: [{ version: '2.0.0', active: true }], runnable: true };
      },
      runMise: async () => '',
      patchNativeBinary: async () => undefined,
      // info 自报版本与安装槽版本不一致（原生二进制被替换）
      execVersionProbe: async () => '1.9.9',
    };
    const result = await BinaryManager.installTool('claude-code', { targetVersion: '2.0.0', inject });
    expect(result.ok).toBe(true);
    expect(result.reportedVersion).toBe('1.9.9');
    expect(result.versionMismatch).toBe(true);
  });

  it('installTool 自报版本与安装槽一致时不标记不符', async () => {
    let snapshotCount = 0;
    const inject = {
      getInstalled: async () => {
        snapshotCount += 1;
        return snapshotCount === 1
          ? { entries: [{ version: '1.2.3', active: true }], runnable: true }
          : { entries: [{ version: '2.0.0', active: true }], runnable: true };
      },
      runMise: async () => '',
      patchNativeBinary: async () => undefined,
      execVersionProbe: async () => '2.0.0',
    };
    const result = await BinaryManager.installTool('claude-code', { targetVersion: '2.0.0', inject });
    expect(result.reportedVersion).toBe('2.0.0');
    expect(result.versionMismatch).toBeUndefined();
  });

  it('installTool 非法 targetVersion → 拒绝且不执行 mise（spec 版本感知契约）', async () => {
    const miseCalls: string[][] = [];
    const inject = {
      getInstalled: async () => ({ entries: [], runnable: false }),
      runMise: async (args: string[]) => {
        miseCalls.push(args);
        return '';
      },
    };
    const result = await BinaryManager.installTool('claude-code', { targetVersion: '1.2', inject });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/非法版本号/);
    expect(miseCalls.length).toBe(0);
  });

  it('removeTool absent → 直接成功', async () => {
    const inject = {
      getInstalled: async () => ({ entries: [], runnable: false }),
      findDependents: async () => [],
    };
    const result = await BinaryManager.removeTool('claude-code', { inject });
    expect(result.ok).toBe(true);
  });

  it('removeTool 多版本残留（broken）→ 放行并清理全部版本', async () => {
    const calls: string[][] = [];
    const inject = {
      // info 首次返回多版本残留（无 active，broken 语义）；清理后返回 absent（复验）
      getInstalled: async () => {
        if (calls.length === 0) {
          return { entries: [{ version: '1.0.0' }, { version: '2.0.0' }], runnable: true };
        }
        return { entries: [], runnable: false };
      },
      findDependents: async () => [],
      runMise: async (args: string[]) => {
        calls.push(args);
        return '';
      },
    };
    const result = await BinaryManager.removeTool('claude-code', { inject });
    expect(result.ok).toBe(true);
    // info uninstall --all 清理全部版本（含未激活残留）
    expect(calls.some((args) => args.includes('uninstall') && args.includes('--all'))).toBe(true);
  });

  it('removeTool 依赖命中 → dependency_blocked', async () => {
    const inject = {
      getInstalled: async () => ({ entries: [{ version: '1.0.0', active: true }], runnable: true }),
      findDependents: async () => ['my-other-tool'],
    };
    const result = await BinaryManager.removeTool('claude-code', { inject });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/依赖/);
  });

  it('removeTool applied → 清理序列 + 复验 absent', async () => {
    const calls: string[][] = [];
    const inject = {
      // info 首次返回已装，清理后返回 absent（复验）
      getInstalled: async () => {
        if (calls.length === 0) return { entries: [{ version: '1.0.0', active: true }], runnable: true };
        return { entries: [], runnable: false };
      },
      findDependents: async () => [],
      runMise: async (args: string[]) => {
        calls.push(args);
        return '';
      },
    };
    const result = await BinaryManager.removeTool('claude-code', { inject });
    expect(result.ok).toBe(true);
    expect(calls.some((args) => args.includes('unuse'))).toBe(true);
  });

  // info Windows 文件锁防护：目标 exe 运行中时升级/卸载的 mise 清理会失败（os error 5），须先拦截
  it('upgradeTool 目标运行中 → 拒绝并提示 PID，不执行 mise', async () => {
    (findRunningPids as jest.Mock).mockResolvedValueOnce([14424, 75544]);
    const runMise = jest.fn(async () => '');
    const inject = {
      getInstalled: async () => ({ entries: [{ version: '1.0.0', active: true }], runnable: true }),
      runMise,
    };
    const result = await BinaryManager.upgradeTool('antigravity-cli', { inject });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/agy 正在运行（PID: 14424, 75544）/);
    expect(runMise).not.toHaveBeenCalled();
  });

  it('removeTool 目标运行中 → 拒绝并提示 PID，不执行 mise', async () => {
    (findRunningPids as jest.Mock).mockResolvedValueOnce([14424]);
    const runMise = jest.fn(async () => '');
    const inject = {
      getInstalled: async () => ({ entries: [{ version: '1.0.0', active: true }], runnable: true }),
      findDependents: async () => [] as string[],
      runMise,
    };
    const result = await BinaryManager.removeTool('antigravity-cli', { inject });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/agy 正在运行（PID: 14424）/);
    expect(runMise).not.toHaveBeenCalled();
  });

  it('getInstalledVersion 返回 active 版本', async () => {
    const inject = {
      getInstalled: async () => ({ entries: [{ version: '1.2.3', active: true }], runnable: true }),
    };
    expect(await BinaryManager.getInstalledVersion('claude-code', { inject })).toBe('1.2.3');
  });

  it('getToolSnapshots 返回事实快照并补齐最新版本', async () => {
    const getLatest = jest.fn(async () => '2.0.0');
    const inject = {
      getInstalled: async () => ({ entries: [{ version: '1.2.3', active: true }], runnable: true }),
      getLatest,
    };
    const snapshots = await BinaryManager.getToolSnapshots({ inject });
    expect(snapshots['claude-code'].fact).toEqual({ status: 'applied', version: '1.2.3' });
    expect(snapshots['claude-code'].latestVersion).toBe('2.0.0');
    expect(getLatest).toHaveBeenCalledWith('claude-code');
  });

  it('getToolSnapshots 未安装工具不查询最新版本', async () => {
    const getLatest = jest.fn(async () => '2.0.0');
    const inject = {
      getInstalled: async () => ({ entries: [], runnable: false }),
      getLatest,
    };
    const snapshots = await BinaryManager.getToolSnapshots({ inject });
    expect(snapshots['claude-code'].fact).toEqual({ status: 'absent' });
    expect(snapshots['claude-code'].latestVersion).toBeUndefined();
    expect(getLatest).not.toHaveBeenCalled();
  });

  it('getToolSnapshots 最新版本查询失败时留空', async () => {
    const inject = {
      getInstalled: async () => ({ entries: [{ version: '1.2.3', active: true }], runnable: true }),
      getLatest: async () => {
        throw new Error('registry down');
      },
    };
    const snapshots = await BinaryManager.getToolSnapshots({ inject });
    expect(snapshots['claude-code'].fact).toEqual({ status: 'applied', version: '1.2.3' });
    expect(snapshots['claude-code'].latestVersion).toBeUndefined();
  });

  it('getToolSnapshots 短时间重复调用命中缓存只构建一次', async () => {
    BinaryManager.invalidateSnapshotCache();
    const spy = jest.spyOn(BinaryManager, 'getToolDefinitions');
    await BinaryManager.getToolSnapshots();
    await BinaryManager.getToolSnapshots();
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('invalidateSnapshotCache 后重新构建快照', async () => {
    BinaryManager.invalidateSnapshotCache();
    const spy = jest.spyOn(BinaryManager, 'getToolDefinitions');
    await BinaryManager.getToolSnapshots();
    BinaryManager.invalidateSnapshotCache();
    await BinaryManager.getToolSnapshots();
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });

  it('getToolSnapshots 并发在途调用复用同一轮查询', async () => {
    BinaryManager.invalidateSnapshotCache();
    let releaseDefs: (() => void) | null = null;
    const spy = jest
      .spyOn(BinaryManager, 'getToolDefinitions')
      .mockImplementation(async () => {
        await new Promise<void>((resolve) => {
          releaseDefs = resolve;
        });
        return [];
      });
    const first = BinaryManager.getToolSnapshots();
    const second = BinaryManager.getToolSnapshots();
    // info 等待首个查询进入构建阶段
    while (!releaseDefs) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    (releaseDefs as () => void)();
    const [a, b] = await Promise.all([first, second]);
    expect(a).toBe(b);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
    BinaryManager.invalidateSnapshotCache();
  });

  it('getToolSnapshots 安装事实查询受并发上限约束', async () => {
    BinaryManager.invalidateSnapshotCache();
    let inFlight = 0;
    let maxInFlight = 0;
    const getInstalled = async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      return { entries: [], runnable: false };
    };
    await BinaryManager.getToolSnapshots({ inject: { getInstalled } });
    expect(maxInFlight).toBeGreaterThan(1);
    expect(maxInFlight).toBeLessThanOrEqual(4);
  });

  it('upgradeTool 显式 target 时执行 prune（清理旧版本）', async () => {
    const calls: string[][] = [];
    const inject = {
      // info 复验时返回新版本 2.0.0（命中 requested）；calls.length 区分前后
      getInstalled: async () =>
        calls.length === 0
          ? { entries: [{ version: '1.0.0', active: true }], runnable: true }
          : { entries: [{ version: '2.0.0', active: true }], runnable: true },
      runMise: async (args: string[]) => {
        calls.push(args);
        return '';
      },
      // info claude-code 为 npmNativeBinary preset：升级后触发补装，注入 no-op
      patchNativeBinary: async () => undefined,
    };
    const result = await BinaryManager.upgradeTool('claude-code', { targetVersion: '2.0.0', inject });
    expect(result.ok).toBe(true);
    // info 升级序列含 prune（清理旧版本）
    expect(calls.some((args) => args.includes('prune'))).toBe(true);
  });

  it('upgradeTool 无 target → 先解析 registry latest 再定向升级并 prune（不盲升 @latest）', async () => {
    const calls: string[][] = [];
    const inject = {
      // info 首次快照为旧版本（触发升级）；复验为新版本（命中解析出的 latest）
      getInstalled: async () =>
        calls.some((args) => args[0] === 'use')
          ? { entries: [{ version: '2.0.0', active: true }], runnable: true }
          : { entries: [{ version: '1.0.0', active: true }], runnable: true },
      runMise: async (args: string[]) => {
        calls.push(args);
        // info latest 查询返回 2.0.0，其余命令（use/reshim/prune）返回空
        return args[0] === 'latest' ? '2.0.0' : '';
      },
      patchNativeBinary: async () => undefined,
    };
    const result = await BinaryManager.upgradeTool('claude-code', { inject });
    expect(result.ok).toBe(true);
    // info 升级 spec 为解析后的具体版本（非 @latest）
    const useCall = calls.find((args) => args[0] === 'use');
    expect(useCall?.includes('npm:@anthropic-ai/claude-code@2.0.0')).toBe(true);
    // info 升级序列含 prune（清理旧版本）
    expect(calls.some((args) => args.includes('prune'))).toBe(true);
  });

  it('upgradeTool 无 target 且 latest 查询失败 → 拒绝升级且不执行 mise use（不盲升）', async () => {
    const calls: string[][] = [];
    const inject = {
      getInstalled: async () => ({ entries: [{ version: '1.0.0', active: true }], runnable: true }),
      runMise: async (args: string[]) => {
        calls.push(args);
        // info latest 查询返回空（registry 瞬时故障）→ 解析失败
        return '';
      },
      patchNativeBinary: async () => undefined,
    };
    const result = await BinaryManager.upgradeTool('openai-codex', { inject });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/最新版本/);
    expect(calls.some((args) => args[0] === 'use')).toBe(false);
  });

  it('upgradeTool prune 失败不连坐升级（容错告警，复验仍通过）', async () => {
    let pruned = false;
    const inject = {
      getInstalled: async () =>
        pruned
          ? { entries: [{ version: '1.0.0' }, { version: '2.0.0', active: true }], runnable: true }
          : { entries: [{ version: '1.0.0', active: true }], runnable: true },
      runMise: async (args: string[]) => {
        // info prune 抛错模拟 Windows 文件锁等清理失败；prune 后 reshim 正常
        if (args.includes('prune')) {
          pruned = true;
          throw new Error('os error 5');
        }
        return '';
      },
      patchNativeBinary: async () => undefined,
    };
    const result = await BinaryManager.upgradeTool('claude-code', { targetVersion: '2.0.0', inject });
    // info 新版本已 active 且事实判定 active 优先 → 升级成功不受 prune 失败影响
    expect(result.ok).toBe(true);
    expect(result.version).toBe('2.0.0');
  });

  it('并发 install/remove 串行互斥执行', async () => {
    let inflight = 0;
    let maxInflight = 0;
    const inject = {
      // info codex（安装）→ absent 触发 mise use+reshim；qwen（卸载）→ applied 触发清理序列
      getInstalled: async (tool: string) =>
        tool === 'codex'
          ? { entries: [], runnable: false }
          : { entries: [{ version: '1.0.0', active: true }], runnable: true },
      findDependents: async () => [],
      // info openai-codex 为 npmNativeBinary preset：注入 no-op 补装（默认走真实补装会查真实 mise 环境）
      patchNativeBinary: async () => undefined,
      runMise: async () => {
        inflight += 1;
        maxInflight = Math.max(maxInflight, inflight);
        await new Promise((r) => setTimeout(r, 10));
        inflight -= 1;
        return '';
      },
    };
    await Promise.all([
      // info name 用 preset id（codex/qwen 是 miseTool 可执行名，非 def.name）
      BinaryManager.installTool('openai-codex', { inject }),
      BinaryManager.removeTool('qwen-code', { inject }),
    ]);
    // info 互斥保证同一时刻最多一个破坏性操作（无互斥时两者 runMise 并发 → maxInflight=2）
    expect(maxInflight).toBe(1);
  });

  it('installTool npm 后端注入 node runtime（qwen-code）', async () => {
    const miseCalls: string[][] = [];
    let snapshotCount = 0;
    const inject = {
      // info 首次 absent 触发安装；安装后复验为 applied（命中 requested）
      getInstalled: async () => {
        snapshotCount += 1;
        return snapshotCount === 1
          ? { entries: [], runnable: false }
          : { entries: [{ version: '0.1.0', active: true }], runnable: true };
      },
      runMise: async (args: string[]) => {
        miseCalls.push(args);
        return '';
      },
    };
    const result = await BinaryManager.installTool('qwen-code', { inject });
    expect(result.ok).toBe(true);
    // info npm 后端 use 命令注入 node@<MISE_NODE_VERSION> runtime 参数（spec 带 npm: 前缀）
    expect(
      miseCalls.some(
        (args) =>
          args[0] === 'use' &&
          args.includes(`node@${MISE_NODE_VERSION}`) &&
          args.some((a) => a.startsWith('npm:')),
      ),
    ).toBe(true);
  });

  it('installTool registry 后端不加 node runtime（opencode）', async () => {
    const miseCalls: string[][] = [];
    let snapshotCount = 0;
    const inject = {
      // info 首次 absent 触发安装；安装后复验为 applied
      getInstalled: async () => {
        snapshotCount += 1;
        return snapshotCount === 1
          ? { entries: [], runnable: false }
          : { entries: [{ version: '1.0.0', active: true }], runnable: true };
      },
      runMise: async (args: string[]) => {
        miseCalls.push(args);
        return '';
      },
    };
    const result = await BinaryManager.installTool('opencode', { inject });
    expect(result.ok).toBe(true);
    const useCall = miseCalls.find((args) => args[0] === 'use');
    expect(useCall).toBeDefined();
    // info registry（aqua）后端：use 命令不含 node@ runtime 参数
    expect(useCall?.some((a) => a.startsWith('node@'))).toBe(false);
    // info spec 为可执行名 opencode@<requested>
    expect(useCall?.some((a) => a.startsWith('opencode@'))).toBe(true);
  });

  it('installTool npm 后端 + npmNativeBinary → 安装成功后调用补装', async () => {
    const patchNativeBinary = jest.fn(async () => undefined);
    let snapshotCount = 0;
    const inject = {
      // info 首次 absent 触发安装；安装后复验为 applied
      getInstalled: async () => {
        snapshotCount += 1;
        return snapshotCount === 1
          ? { entries: [], runnable: false }
          : { entries: [{ version: '2.0.0', active: true }], runnable: true };
      },
      runMise: async () => '',
      patchNativeBinary,
    };
    const result = await BinaryManager.installTool('claude-code', { inject });
    expect(result.ok).toBe(true);
    // info npmNativeBinary preset：安装完成后触发平台原生二进制补装
    expect(patchNativeBinary).toHaveBeenCalledTimes(1);
  });

  it('installTool npmNativeBinary 补装失败 → 返回失败结果', async () => {
    const patchNativeBinary = jest.fn(async () => {
      throw new Error('download failed');
    });
    let snapshotCount = 0;
    const inject = {
      getInstalled: async () => {
        snapshotCount += 1;
        return snapshotCount === 1
          ? { entries: [], runnable: false }
          : { entries: [{ version: '2.0.0', active: true }], runnable: true };
      },
      runMise: async () => '',
      patchNativeBinary,
    };
    const result = await BinaryManager.installTool('claude-code', { inject });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/原生二进制补装失败/);
  });

  it('installTool 非 npmNativeBinary preset 不触发补装（qwen-code）', async () => {
    const patchNativeBinary = jest.fn(async () => undefined);
    let snapshotCount = 0;
    const inject = {
      getInstalled: async () => {
        snapshotCount += 1;
        return snapshotCount === 1
          ? { entries: [], runnable: false }
          : { entries: [{ version: '0.1.0', active: true }], runnable: true };
      },
      runMise: async () => '',
      patchNativeBinary,
    };
    const result = await BinaryManager.installTool('qwen-code', { inject });
    expect(result.ok).toBe(true);
    expect(patchNativeBinary).not.toHaveBeenCalled();
  });

  it('installTool DSH shell-out：先就绪 node runtime 且 use 传 shellOutNpm/prependPath/prerelease', async () => {
    interface MiseCall {
      args: string[];
      opts: { timeoutMs?: number; includePrerelease?: boolean; shellOutNpm?: boolean; prependPath?: string };
    }
    const calls: MiseCall[] = [];
    let snapshotCount = 0;
    const inject = {
      // info 首次 absent 触发安装；安装后复验为 applied
      getInstalled: async () => {
        snapshotCount += 1;
        return snapshotCount === 1
          ? { entries: [], runnable: false }
          : { entries: [{ version: '0.1.0', active: true }], runnable: true };
      },
      runMise: async (args: string[], opts?: { timeoutMs?: number; includePrerelease?: boolean; shellOutNpm?: boolean; prependPath?: string }) => {
        calls.push({ args, opts: opts ?? {} });
        return '';
      },
    };
    const result = await BinaryManager.installTool('deepseek-harness', { inject });
    expect(result.ok).toBe(true);
    // info shell-out 前置：先确保 node runtime 就绪（use -g --pin node@<version>）
    expect(
      calls.some(
        (c) =>
          c.args[0] === 'use' &&
          c.args.includes('--pin') &&
          c.args.includes(`node@${MISE_NODE_VERSION}`),
      ),
    ).toBe(true);
    // info 安装 use 调用：releaseAge + npm spec + shellOutNpm + prependPath + includePrerelease
    const installCall = calls.find(
      (c) => c.args[0] === 'use' && c.args.includes('--minimum-release-age'),
    );
    expect(installCall).toBeDefined();
    expect(installCall?.args.some((a) => a.startsWith('npm:'))).toBe(true);
    expect(installCall?.opts.shellOutNpm).toBe(true);
    expect(typeof installCall?.opts.prependPath).toBe('string');
    expect((installCall?.opts.prependPath ?? '').length).toBeGreaterThan(0);
    expect(installCall?.opts.includePrerelease).toBe(true);
  });

  it('installTool DSH shell-out 回传 shim 自报版本（与安装槽不一致时标记不符）', async () => {
    let snapshotCount = 0;
    const inject = {
      getInstalled: async () => {
        snapshotCount += 1;
        return snapshotCount === 1
          ? { entries: [], runnable: false }
          : { entries: [{ version: '0.2.0-rc.2', active: true }], runnable: true };
      },
      runMise: async () => '',
      // info shim 实际解析到的是另一个版本（手工安装过其它版本）
      execVersionProbe: async () => '0.1.9',
    };
    const result = await BinaryManager.installTool('deepseek-harness', { inject });
    expect(result.ok).toBe(true);
    expect(result.reportedVersion).toBe('0.1.9');
    expect(result.versionMismatch).toBe(true);
  });

  it('installTool DSH shell-out 自报版本一致时不标记不符', async () => {
    let snapshotCount = 0;
    const inject = {
      getInstalled: async () => {
        snapshotCount += 1;
        return snapshotCount === 1
          ? { entries: [], runnable: false }
          : { entries: [{ version: '0.2.0-rc.2', active: true }], runnable: true };
      },
      runMise: async () => '',
      execVersionProbe: async () => 'dsh 0.2.0-rc.2',
    };
    const result = await BinaryManager.installTool('deepseek-harness', { inject });
    expect(result.reportedVersion).toBe('0.2.0-rc.2');
    expect(result.versionMismatch).toBeUndefined();
  });

  it('upgradeTool DSH 无 target → 解析 prerelease latest 定向升级（--minimum-release-age + includePrerelease）', async () => {
    interface MiseCall {
      args: string[];
      opts: { includePrerelease?: boolean };
    }
    const calls: MiseCall[] = [];
    let useCount = 0;
    const inject = {
      // info 首次快照为旧 rc（触发升级）；复验为解析出的 latest（命中 requested）
      getInstalled: async () =>
        useCount === 0
          ? { entries: [{ version: '0.1.0-rc.7', active: true }], runnable: true }
          : { entries: [{ version: '0.1.1-rc.2', active: true }], runnable: true },
      runMise: async (args: string[], opts?: { includePrerelease?: boolean }) => {
        calls.push({ args, opts: opts ?? {} });
        if (args[0] === 'use') useCount += 1;
        // info latest 查询返回含预发布的最高版本，其余命令返回空
        return args[0] === 'latest' ? '0.1.1-rc.2' : '';
      },
    };
    const result = await BinaryManager.upgradeTool('deepseek-harness', { inject });
    expect(result.ok).toBe(true);
    // info latest 解析走 prerelease 查询线（--minimum-release-age 0s + npm: 前缀 spec）
    const latestCall = calls.find((c) => c.args[0] === 'latest');
    expect(latestCall?.args).toEqual(['latest', '--minimum-release-age', '0s', 'npm:@deepseek-ai/dsh']);
    expect(latestCall?.opts.includePrerelease).toBe(true);
    // info 升级 use 调用：spec 为解析后的版本（非 @latest）且 opts.includePrerelease 为 true
    const installCall = calls.find(
      (c) => c.args[0] === 'use' && c.args.includes('--minimum-release-age'),
    );
    expect(installCall).toBeDefined();
    expect(installCall?.args.some((a) => a === 'npm:@deepseek-ai/dsh@0.1.1-rc.2')).toBe(true);
    expect(installCall?.opts.includePrerelease).toBe(true);
  });

  it('getLatestVersion DSH 查 prerelease（latest --minimum-release-age 0s + includePrerelease）', async () => {
    interface MiseCall {
      args: string[];
      opts: { includePrerelease?: boolean };
    }
    const calls: MiseCall[] = [];
    const inject = {
      runMise: async (args: string[], opts?: { includePrerelease?: boolean }) => {
        calls.push({ args, opts: opts ?? {} });
        return '0.1.0';
      },
    };
    const version = await BinaryManager.getLatestVersion('deepseek-harness', { inject });
    expect(version).toBe('0.1.0');
    // info prerelease 查询线：latest 带 --minimum-release-age 0s，spec 为 npm: 前缀
    expect(calls[0].args).toEqual(['latest', '--minimum-release-age', '0s', 'npm:@deepseek-ai/dsh']);
    expect(calls[0].opts.includePrerelease).toBe(true);
  });

  describe('必需 peer 依赖校验（requiredPeer）', () => {
    // info 取 mock 模块的 resolve 配置钩子（各用例自配置；默认抛错 = host 缺失 fail-open）
    const moduleMock = jest.requireMock('node:module') as {
      __setPeerResolve: (fn: (request: string) => string) => void;
    };
    beforeEach(() => {
      moduleMock.__setPeerResolve((request) => {
        throw new Error(`Cannot find module '${request}'`);
      });
    });

    it('installTool DSH peer 缺失 → 判定安装不完整失败（传递 peer 漏装场景）', async () => {
      moduleMock.__setPeerResolve((request) => {
        if (request === '@deepseek-ai/dsh-agent-loop') return '/fake/dsh-agent-loop/lib/index.js';
        // info dsh-scope 仅是传递 peer：npm 平铺安装可能漏装
        throw new Error(`Cannot find module '${request}'`);
      });
      let snapshotCount = 0;
      const inject = {
        // info 首次 absent 触发安装；复验 applied（版本命中）但 peer 缺失
        getInstalled: async () => {
          snapshotCount += 1;
          return snapshotCount === 1
            ? { entries: [], runnable: false }
            : { entries: [{ version: '0.1.1-rc.2', active: true }], runnable: true };
        },
        runMise: async () => '',
      };
      const result = await BinaryManager.installTool('deepseek-harness', {
        targetVersion: '0.1.1-rc.2',
        inject,
      });
      expect(result.ok).toBe(false);
      expect(result.message).toContain('dsh-scope');
    });

    it('installTool DSH peer 完整 → 安装成功', async () => {
      moduleMock.__setPeerResolve((request) => `/fake/${request}/lib/index.js`);
      let snapshotCount = 0;
      const inject = {
        getInstalled: async () => {
          snapshotCount += 1;
          return snapshotCount === 1
            ? { entries: [], runnable: false }
            : { entries: [{ version: '0.1.1-rc.2', active: true }], runnable: true };
        },
        runMise: async () => '',
      };
      const result = await BinaryManager.installTool('deepseek-harness', {
        targetVersion: '0.1.1-rc.2',
        inject,
      });
      expect(result.ok).toBe(true);
      expect(result.version).toBe('0.1.1-rc.2');
    });

    it('host 不可解析（上游重构包结构）→ fail-open 不据此判失败', async () => {
      // info beforeEach 默认：resolve 恒抛错（host 缺失）
      let snapshotCount = 0;
      const inject = {
        getInstalled: async () => {
          snapshotCount += 1;
          return snapshotCount === 1
            ? { entries: [], runnable: false }
            : { entries: [{ version: '0.1.1-rc.2', active: true }], runnable: true };
        },
        runMise: async () => '',
      };
      const result = await BinaryManager.installTool('deepseek-harness', {
        targetVersion: '0.1.1-rc.2',
        inject,
      });
      expect(result.ok).toBe(true);
    });

    it('无 requiredPeer 的 preset（qwen-code）不触发 peer 校验', async () => {
      const resolveCalls: string[] = [];
      moduleMock.__setPeerResolve((request) => {
        resolveCalls.push(request);
        return `/fake/${request}/lib/index.js`;
      });
      let snapshotCount = 0;
      const inject = {
        getInstalled: async () => {
          snapshotCount += 1;
          return snapshotCount === 1
            ? { entries: [], runnable: false }
            : { entries: [{ version: '0.1.0', active: true }], runnable: true };
        },
        runMise: async () => '',
      };
      const result = await BinaryManager.installTool('qwen-code', { inject });
      expect(result.ok).toBe(true);
      expect(resolveCalls).toEqual([]);
    });
  });

  it('installTool pipx 后端：自供 Python + 不注入 node runtime + 释放全局 python 选择（hermes）', async () => {
    interface MiseCall {
      args: string[];
      opts?: { extraEnv?: Record<string, string> };
    }
    const calls: MiseCall[] = [];
    const providePython = jest.fn(async () => '/fake/python');
    let snapshotCount = 0;
    const inject = {
      // info 首次 absent 触发安装；安装后复验为 applied
      getInstalled: async () => {
        snapshotCount += 1;
        return snapshotCount === 1
          ? { entries: [], runnable: false }
          : { entries: [{ version: '0.1.0', active: true }], runnable: true };
      },
      runMise: async (args: string[], opts?: { extraEnv?: Record<string, string> }) => {
        calls.push({ args, opts });
        return '';
      },
      providePython,
    };
    const result = await BinaryManager.installTool('hermes', { inject });
    expect(result.ok).toBe(true);
    // info 自供 Python 解释器按 pipx 后端所需版本请求
    expect(providePython).toHaveBeenCalledWith('3.12');
    const useCall = calls.find((c) => c.args[0] === 'use');
    // info pipx 后端 use 命令不注入 node runtime，spec 为 pipx: 前缀
    expect(useCall?.args.some((a) => a.startsWith('node@'))).toBe(false);
    expect(useCall?.args.some((a) => a.startsWith('pipx:'))).toBe(true);
    // info 子进程环境注入 UV_PYTHON（解释器指定走 extraEnv）
    expect(useCall?.opts?.extraEnv?.UV_PYTHON).toBe('/fake/python');
    // info 安装后释放 mise 全局 python 选择（--no-prune 仅移除记录保留目录）
    expect(calls.some((c) => c.args[0] === 'unuse' && c.args.includes('--no-prune'))).toBe(true);
  });

  it('upgradeTool pipx 后端显式 target 不执行 prune（pyvenv.cfg 引用保留）', async () => {
    const calls: string[][] = [];
    const inject = {
      // info 复验恒 applied（命中 requested）
      getInstalled: async () => ({ entries: [{ version: '0.1.1', active: true }], runnable: true }),
      runMise: async (args: string[]) => {
        calls.push(args);
        return '';
      },
      providePython: async () => '/fake/python',
    };
    const result = await BinaryManager.upgradeTool('hermes', { targetVersion: '0.1.1', inject });
    expect(result.ok).toBe(true);
    // info pipx 工具的安装目录被 venv 引用，prune 卸载会破坏依赖链，跳过清理
    expect(calls.some((args) => args[0] === 'prune')).toBe(false);
    expect(calls.some((args) => args[0] === 'use' && args.some((a) => a.startsWith('pipx:')))).toBe(true);
  });

  it('getDependents 返回依赖列表', async () => {
    const findDependents = jest.fn(async () => ['npm:x']);
    const inject = { findDependents };
    const dependents = await BinaryManager.getDependents('claude-code', { inject });
    expect(dependents).toEqual(['npm:x']);
    // info 断言 findDependents 收到 def.tool（claude-code npm 后端 → npm:@anthropic-ai/claude-code）
    expect(findDependents).toHaveBeenCalledWith('npm:@anthropic-ai/claude-code');
  });

  it('getDependents 未知 name 返回空数组', async () => {
    const findDependents = jest.fn(async () => ['npm:x']);
    const inject = { findDependents };
    const dependents = await BinaryManager.getDependents('no-such-tool', { inject });
    expect(dependents).toEqual([]);
    // info 未知 name 不解析 def，findDependents 不应被调用
    expect(findDependents).not.toHaveBeenCalled();
  });

  describe('searchRegistry', () => {
    it('空查询直接返回空数组（不触发 mise）', async () => {
      const runMise = jest.fn(async () => '[]');
      const results = await BinaryManager.searchRegistry('   ', { inject: { runMise } });
      expect(results).toEqual([]);
      expect(runMise).not.toHaveBeenCalled();
    });

    it('解析 registry --json 并按名称模糊过滤', async () => {
      BinaryManager.resetCachesForTests();
      const runMise = jest.fn(async () =>
        JSON.stringify([
          { short: 'uv', backends: ['pipx:uv', 'cargo:uv'] },
          { short: 'uvx', backends: ['pipx:uv'] },
          { short: null, backends: ['npm:x'] },
          { short: 'weird' },
        ]),
      );
      const results = await BinaryManager.searchRegistry('UV', {
        inject: { runMise },
      });
      // info 大小写不敏感命中 uv/uvx；short 缺失或 backends 为空的条目被剔除
      expect(results).toEqual([
        { name: 'uv', tool: 'pipx:uv' },
        { name: 'uvx', tool: 'pipx:uv' },
      ]);
      expect(runMise).toHaveBeenCalledWith(['registry', '--json']);
    });

    it('registry 查询失败时抛错（fail-visible 不静默返回空）', async () => {
      BinaryManager.resetCachesForTests();
      const runMise = jest.fn(async () => {
        throw new Error('mise not found');
      });
      await expect(
        BinaryManager.searchRegistry('uv', { inject: { runMise } }),
      ).rejects.toThrow('mise not found');
    });

    it('TTL 缓存生效：第二次查询不重复触发 mise registry', async () => {
      BinaryManager.resetCachesForTests();
      const runMise = jest.fn(async () =>
        JSON.stringify([{ short: 'uv', backends: ['pipx:uv'] }]),
      );
      await BinaryManager.searchRegistry('uv', { inject: { runMise } });
      await BinaryManager.searchRegistry('u', { inject: { runMise } });
      // info 10 分钟 TTL 内仅首查触发 mise，第二次命中缓存
      expect(runMise).toHaveBeenCalledTimes(1);
    });
  });

  describe('installByName', () => {
    it('未知工具名 → 拒绝', async () => {
      const result = await BinaryManager.installByName('no-such-tool');
      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/未知/);
    });

    it('applied 且无 target → 直接成功不触发安装', async () => {
      let snapshotCount = 0;
      const inject = {
        getInstalled: async () => {
          snapshotCount += 1;
          return { entries: [{ version: '1.2.3', active: true }], runnable: true };
        },
        runMise: jest.fn(async () => ''),
      };
      const result = await BinaryManager.installByName('claude-code', undefined, { inject });
      expect(result.ok).toBe(true);
      expect(result.message).toMatch(/无需重复安装/);
      expect((inject.runMise as jest.Mock).mock.calls.length).toBe(0);
      // info 决策仅消费一次快照，未进 installTool 安装序列
      expect(snapshotCount).toBe(1);
    });

    it('applied 但显式 pin 其他版本 → 委托 installTool 定向安装', async () => {
      const miseCalls: string[][] = [];
      let snapshotCount = 0;
      const inject = {
        getInstalled: async () => {
          snapshotCount += 1;
          // info 首次快照为旧版本；installTool 复验为新版本
          return snapshotCount === 1
            ? { entries: [{ version: '1.2.3', active: true }], runnable: true }
            : { entries: [{ version: '2.0.0', active: true }], runnable: true };
        },
        runMise: async (args: string[]) => {
          miseCalls.push(args);
          return '';
        },
      };
      const result = await BinaryManager.installByName('qwen-code', '2.0.0', { inject });
      expect(result.ok).toBe(true);
      expect(miseCalls.some((args) => args[0] === 'use')).toBe(true);
    });

    it('多版本残留（broken）→ 委托 installTool 重装恢复', async () => {
      // info 自定义工具无 npmNativeBinary 补装特性（installByName 的 inject 不透传补装钩子）
      await BinaryPreferenceStore.setCustomTools([{ name: 'my-cli', tool: 'npm:my-cli' }]);
      const miseCalls: string[][] = [];
      let snapshotCount = 0;
      const inject = {
        getInstalled: async () => {
          snapshotCount += 1;
          // info 快照 1/2：installByName 决策与 installTool 预检均为多版本残留（无 active，broken 语义）；
          // info 快照 3：安装后复验为新版本 active
          return snapshotCount < 3
            ? { entries: [{ version: '1.0.0' }, { version: '2.0.0' }], runnable: true }
            : { entries: [{ version: '2.0.0', active: true }], runnable: true };
        },
        runMise: async (args: string[]) => {
          miseCalls.push(args);
          return '';
        },
      };
      const result = await BinaryManager.installByName('my-cli', undefined, { inject });
      expect(result.ok).toBe(true);
      // info 残留不 fail-closed：mise use 重建 active 条目后即可用
      expect(miseCalls.some((args) => args[0] === 'use')).toBe(true);
    });

    it('unknown 状态 → fail-closed 拒绝', async () => {
      const runMise = jest.fn(async () => '');
      const inject = {
        getInstalled: async () => ({ entries: [], runnable: true }),
        runMise,
      };
      const result = await BinaryManager.installByName('claude-code', undefined, { inject });
      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/无法确认/);
      expect(runMise).not.toHaveBeenCalled();
    });

    it('非法 targetVersion → 拒绝且不执行 mise', async () => {
      const runMise = jest.fn(async () => '');
      const inject = {
        getInstalled: async () => ({ entries: [], runnable: false }),
        runMise,
      };
      const result = await BinaryManager.installByName('claude-code', '1.2', { inject });
      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/非法版本号/);
      expect(runMise).not.toHaveBeenCalled();
    });
  });

  describe('变更通知（onChange）', () => {
    it('installTool 成功广播 install 事件（含版本）', async () => {
      const listener = jest.fn();
      const unsubscribe = BinaryManager.onChange(listener);
      let snapshotCount = 0;
      const inject = {
        // info 首次 absent 触发安装；安装后复验为 applied
        getInstalled: async () => {
          snapshotCount += 1;
          return snapshotCount === 1
            ? { entries: [], runnable: false }
            : { entries: [{ version: '2.0.0', active: true }], runnable: true };
        },
        runMise: async () => '',
        patchNativeBinary: async () => undefined,
      };
      const result = await BinaryManager.installTool('claude-code', { inject });
      expect(result.ok).toBe(true);
      expect(listener).toHaveBeenCalledWith({
        toolId: 'claude-code',
        action: 'install',
        version: '2.0.0',
      });
      unsubscribe();
    });

    it('upgradeTool 成功广播 upgrade 事件（含版本）', async () => {
      const listener = jest.fn();
      const unsubscribe = BinaryManager.onChange(listener);
      const inject = {
        // info 复验恒 applied（命中 requested）
        getInstalled: async () => ({ entries: [{ version: '2.0.0', active: true }], runnable: true }),
        runMise: async (args: string[]) => (args[0] === 'latest' ? '2.0.0' : ''),
        patchNativeBinary: async () => undefined,
      };
      const result = await BinaryManager.upgradeTool('claude-code', { inject });
      expect(result.ok).toBe(true);
      expect(listener).toHaveBeenCalledWith({
        toolId: 'claude-code',
        action: 'upgrade',
        version: '2.0.0',
      });
      unsubscribe();
    });

    it('removeTool 成功广播 remove 事件', async () => {
      const listener = jest.fn();
      const unsubscribe = BinaryManager.onChange(listener);
      let snapshotCount = 0;
      const inject = {
        // info 首次返回已装，清理后返回 absent（复验）
        getInstalled: async () => {
          snapshotCount += 1;
          return snapshotCount === 1
            ? { entries: [{ version: '1.0.0', active: true }], runnable: true }
            : { entries: [], runnable: false };
        },
        findDependents: async () => [],
        runMise: async () => '',
      };
      const result = await BinaryManager.removeTool('claude-code', { inject });
      expect(result.ok).toBe(true);
      expect(listener).toHaveBeenCalledWith({ toolId: 'claude-code', action: 'remove' });
      unsubscribe();
    });

    it('onChange 返回的取消订阅函数可停止接收事件', async () => {
      const listener = jest.fn();
      const unsubscribe = BinaryManager.onChange(listener);
      unsubscribe();
      let snapshotCount = 0;
      const inject = {
        getInstalled: async () => {
          snapshotCount += 1;
          return snapshotCount === 1
            ? { entries: [], runnable: false }
            : { entries: [{ version: '2.0.0', active: true }], runnable: true };
        },
        runMise: async () => '',
        patchNativeBinary: async () => undefined,
      };
      const result = await BinaryManager.installTool('claude-code', { inject });
      expect(result.ok).toBe(true);
      expect(listener).not.toHaveBeenCalled();
    });

    it('installTool 失败（复验未命中）不广播', async () => {
      const listener = jest.fn();
      const unsubscribe = BinaryManager.onChange(listener);
      const inject = {
        // info 复验仍 absent：安装验证失败 → 不广播
        getInstalled: async () => ({ entries: [], runnable: false }),
        runMise: async () => '',
        patchNativeBinary: async () => undefined,
      };
      const result = await BinaryManager.installTool('claude-code', { inject });
      expect(result.ok).toBe(false);
      expect(listener).not.toHaveBeenCalled();
      unsubscribe();
    });

    it('installTool no-op（已 applied 且无 target）不广播', async () => {
      const listener = jest.fn();
      const unsubscribe = BinaryManager.onChange(listener);
      const inject = {
        getInstalled: async () => ({ entries: [{ version: '1.2.3', active: true }], runnable: true }),
        runMise: async () => '',
        patchNativeBinary: async () => undefined,
      };
      const result = await BinaryManager.installTool('claude-code', { inject });
      expect(result.ok).toBe(true);
      expect(listener).not.toHaveBeenCalled();
      unsubscribe();
    });
  });
});
