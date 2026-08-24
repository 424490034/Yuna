// src/main/utils/binary/__tests__/BinaryManager.test.ts
import path from 'path';
import os from 'os';
import fs from 'fs';
import { KnexDatabase } from '../../sqlite3/knex';
import { BinaryManager } from '../BinaryManager';
import { BinaryPreferenceStore } from '../../nodeServer/store/ai/binaryPreference';
import { MISE_NODE_VERSION } from '../binaryEnv';

// info 测试隔离：将 SQLite 落盘路径重定向到系统临时目录（避免污染真实库 + 规避沙箱 EPERM）
jest.mock('../../../config/folderAssets', () => {
  const actual = jest.requireActual('../../../config/folderAssets');
  return {
    ...actual,
    DATABASE_PATH: jest.requireActual('path').join(jest.requireActual('os').tmpdir(), 'yuan-platform-binary-manager-test'),
  };
});

// info 测试专用 DB 目录（与上方 jest.mock 保持一致）
const TEST_DB_DIR = path.join(os.tmpdir(), 'yuan-platform-binary-manager-test');

describe('BinaryManager', () => {
  // info 与主进程启动一致：先清空并初始化 SQLite 连接（触发 store 建表注册），否则 querySql 抛 not have database
  beforeAll(async () => {
    fs.rmSync(TEST_DB_DIR, { recursive: true, force: true });
    fs.mkdirSync(TEST_DB_DIR, { recursive: true });
    await KnexDatabase.connect();
  });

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

  it('removeTool conflict → 拒绝卸载', async () => {
    const inject = {
      getInstalled: async () => ({
        entries: [{ version: '1.0.0' }, { version: '2.0.0' }],
        runnable: true,
      }),
      findDependents: async () => [],
    };
    const result = await BinaryManager.removeTool('claude-code', { inject });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/无法安全卸载/);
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

  it('getInstalledVersion 返回 active 版本', async () => {
    const inject = {
      getInstalled: async () => ({ entries: [{ version: '1.2.3', active: true }], runnable: true }),
    };
    expect(await BinaryManager.getInstalledVersion('claude-code', { inject })).toBe('1.2.3');
  });

  it('getToolSnapshots 返回事实快照', async () => {
    const inject = {
      getInstalled: async () => ({ entries: [{ version: '1.2.3', active: true }], runnable: true }),
    };
    const snapshots = await BinaryManager.getToolSnapshots({ inject });
    expect(snapshots['claude-code'].fact).toEqual({ status: 'applied', version: '1.2.3' });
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

  it('installTool npm 后端注入 node runtime（gemini-cli）', async () => {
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
    const result = await BinaryManager.installTool('gemini-cli', { inject });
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

  it('installTool 非 npmNativeBinary preset 不触发补装（gemini-cli）', async () => {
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
    const result = await BinaryManager.installTool('gemini-cli', { inject });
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

  it('upgradeTool DSH 传 prerelease 标志（--minimum-release-age + includePrerelease）', async () => {
    interface MiseCall {
      args: string[];
      opts: { includePrerelease?: boolean };
    }
    const calls: MiseCall[] = [];
    const inject = {
      // info 复验恒 applied（命中 requested）
      getInstalled: async () => ({ entries: [{ version: '0.2.0', active: true }], runnable: true }),
      runMise: async (args: string[], opts?: { includePrerelease?: boolean }) => {
        calls.push({ args, opts: opts ?? {} });
        return '';
      },
    };
    const result = await BinaryManager.upgradeTool('deepseek-harness', { inject });
    expect(result.ok).toBe(true);
    // info 升级 use 调用含 prerelease 标志（--minimum-release-age）且 opts.includePrerelease 为 true
    const installCall = calls.find(
      (c) => c.args[0] === 'use' && c.args.includes('--minimum-release-age'),
    );
    expect(installCall).toBeDefined();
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
});
