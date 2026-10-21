/**
 * gitRpc statusForRoot 测试 — 参考项目只读 git 状态探测（文件树徽标数据源）。
 *
 * 覆盖：git 仓库参考根返回变更、非 git 目录降级 isRepo:false（不报错）、
 * 未知 rootKey 拒绝、main 键等价主根 status 语义。
 * 另覆盖 rootKey 多根通道：status/stageAll/commit/push 以参考根为 cwd 执行
 * （断言子进程执行参数）、未命中 rootKey 错误形状、缺省 rootKey 完全向后兼容。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

// info 必须先于 gitRpc 依赖链执行（undici 7 需要 MessagePort 全局）
import './helpers/messagePortPolyfill';

// info 全量并发跑时真实 git 子进程冷启动可能超 jest 默认 5s，放宽到 30s 防超时连锁失败
jest.setTimeout(30000);

// info 隔离重依赖链：workspaceRpc→yunaAppWindow→main.ts 会拉起整个主进程（jest 下不可加载）
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
	getYunaWindowById: jest.fn(() => null),
	broadcastToYunaWindows: jest.fn(),
}));

import gitRpc from '../gitRpc';
import { workspaceStore } from '../workspaceSnapshot';
import { StoreStorageKey } from '../../../../../consts';

/** 记录 git 子进程执行参数（file/args/cwd），供断言各动作的真实执行根；仅记录不拦截 */
const mockExecCalls: { file: string; args: string[]; cwd: string }[] = [];

jest.mock('node:child_process', () => {
  const actual = jest.requireActual('node:child_process') as typeof import('node:child_process');
  const actualUtil = jest.requireActual('node:util') as typeof import('node:util');
  /** 原生 execFile 的 Promise 化版本类型（保持解析形状为 {stdout, stderr}） */
  type ExecFilePromisified = (
    file: string,
    args: string[],
    options: Record<string, unknown>,
  ) => Promise<{ stdout: string; stderr: string }>;
  const actualPromisified = actualUtil.promisify(
    actual.execFile,
  ) as unknown as ExecFilePromisified;
  // 包装版 execFile：先记录执行参数再原样透传（兼容回调式任意重载形态）
  const recordExecFile = (...fnArgs: unknown[]) => {
    const options = fnArgs[2];
    const cwd =
      options && typeof options === 'object'
        ? (options as { cwd?: string }).cwd ?? ''
        : '';
    mockExecCalls.push({
      file: String(fnArgs[0]),
      args: Array.isArray(fnArgs[1]) ? (fnArgs[1] as unknown[]).map(String) : [],
      cwd,
    });
    return (actual.execFile as unknown as (...innerArgs: unknown[]) => unknown)(...fnArgs);
  };
  // info 必须保留 promisify.custom：缺失时 promisify(execFile) 退化为仅取首个回调值，破坏 {stdout, stderr} 解析形状
  Object.defineProperty(recordExecFile, actualUtil.promisify.custom, {
    value: (file: string, args: string[], options: Record<string, unknown>) => {
      const opt = (options ?? {}) as { cwd?: string };
      mockExecCalls.push({ file, args: args.map(String), cwd: opt.cwd ?? '' });
      return actualPromisified(file, args, options);
    },
  });
  return { ...actual, execFile: recordExecFile };
});

const execFileAsync = promisify(execFile);

type Props = Parameters<typeof gitRpc>[0];

let mainRoot = '';
let refRoot = '';
let plainDir = '';
let refRootKey = '';

/** 规范化路径键（统一斜杠 + 小写，与 rootKey 语义一致） */
function normKey(p: string): string {
  return p.trim().replace(/\\/g, '/').toLowerCase();
}

/** 构造 RPC 入参 */
function makeProps(action: string, args: unknown[]): Props {
  return {
    requestBody: { body: { action, args } },
  } as unknown as Props;
}

beforeAll(async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'git-statusforroot-'));
  mainRoot = path.join(base, 'main');
  refRoot = path.join(base, 'ref-repo');
  plainDir = path.join(base, 'plain');
  await fs.mkdir(mainRoot, { recursive: true });
  await fs.mkdir(refRoot, { recursive: true });
  await fs.mkdir(plainDir, { recursive: true });
  // info 参考根初始化为独立 git 仓库（未提交的 untracked 文件即可驱动 status）
  await execFileAsync('git', ['init', '-q'], { cwd: refRoot });
  await fs.writeFile(path.join(refRoot, 'changed.txt'), 'x');
  refRootKey = refRoot.replace(/\\/g, '/').toLowerCase();
  workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
    root: mainRoot,
    recents: [mainRoot],
    refsByProject: {
      [mainRoot.replace(/\\/g, '/').toLowerCase()]: [refRoot],
    },
    untitledConfigPath: null,
  });
});

afterAll(async () => {
  workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
  await fs.rm(path.dirname(mainRoot), { recursive: true, force: true });
});

describe('git:statusForRoot', () => {
  it('git 仓库参考根返回变更（只读探测）', async () => {
    const r = await gitRpc(makeProps('git:statusForRoot', [refRootKey]));
    expect(r.ok).toBe(true);
    expect(r.isRepo).toBe(true);
    expect((r.changedPaths as string[]).some((p) => p === 'changed.txt')).toBe(true);
    expect(r.pathStatus).toMatchObject({ 'changed.txt': { xy: '??' } });
  });

  it('非 git 目录降级 isRepo:false 不报错', async () => {
    const plainKey = plainDir.replace(/\\/g, '/').toLowerCase();
    // info 临时把 plain 目录注册为第二个参考项目以覆盖非 git 场景
    const snapshot = workspaceStore.get(StoreStorageKey.IdeYunaWorkspaceStore) as {
      refsByProject: Record<string, string[]>;
    };
    const mainKey = mainRoot.replace(/\\/g, '/').toLowerCase();
    snapshot.refsByProject[mainKey] = [...(snapshot.refsByProject[mainKey] ?? []), plainDir];
    workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
      root: mainRoot,
      recents: [mainRoot],
      refsByProject: snapshot.refsByProject,
      untitledConfigPath: null,
    });
    const r = await gitRpc(makeProps('git:statusForRoot', [plainKey]));
    expect(r).toMatchObject({ ok: true, isRepo: false });
    // info 降级响应携带归类文案与原始失败文本（供诊断与 UI 精细化提示）
    expect(typeof r.reason).toBe('string');
    expect((r.reason as string).length).toBeGreaterThan(0);
    expect(typeof r.detail).toBe('string');
  });

  it('未知 rootKey 拒绝', async () => {
    const r = await gitRpc(makeProps('git:statusForRoot', ['d:/nowhere']));
    expect(r).toMatchObject({ ok: false, error: 'unknown-root' });
  });

  it('main 键走主根探测；非 git 主根降级 isRepo:false（区别于 git:status 的失败语义）', async () => {
    const viaStatusForRoot = await gitRpc(makeProps('git:statusForRoot', ['main']));
    // info 主根为普通目录（非 git）：statusForRoot 面向徽标优雅降级，git:status 面向面板诚实失败
    expect(viaStatusForRoot).toMatchObject({ ok: true, isRepo: false });
    const viaStatus = await gitRpc(makeProps('git:status', []));
    expect(viaStatus.ok).toBe(false);
  });
});

describe('rootKey 多根通道（status/stageAll/commit/push 按参考根执行）', () => {
  /** 参考根配套的裸远端仓库（push 成功用例使用） */
  let bareRemote = '';
  /** 参考根 git 自报的仓库顶层（规范化键；topLevel 字符串写法可能与 mkdtemp 原始路径有差异） */
  let refTopKey = '';

  beforeAll(async () => {
    // info 为参考根配置局部提交身份与裸远端 origin（仅测试临时仓库内，不触碰全局 git 配置）
    await execFileAsync('git', ['config', 'user.email', 'test@example.com'], { cwd: refRoot });
    await execFileAsync('git', ['config', 'user.name', 'tester'], { cwd: refRoot });
    await execFileAsync('git', ['config', 'commit.gpgsign', 'false'], { cwd: refRoot });
    bareRemote = path.join(path.dirname(mainRoot), 'ref-origin.git');
    await execFileAsync('git', ['init', '--bare', '-q', bareRemote]);
    await execFileAsync('git', ['remote', 'add', 'origin', bareRemote], { cwd: refRoot });
    const top = await execFileAsync('git', ['rev-parse', '--show-toplevel'], { cwd: refRoot });
    refTopKey = normKey(top.stdout.trim());
  });

  it('git:status 带 rootKey 以参考根为 cwd 执行并返回参考根变更', async () => {
    mockExecCalls.length = 0;
    const r = await gitRpc(makeProps('git:status', [refRootKey]));
    expect(r.ok).toBe(true);
    expect((r.changedPaths as string[]).some((p) => p === 'changed.txt')).toBe(true);
    // info 断言子进程执行参数：存在以参考根为 cwd 的调用，且无任何调用落在主根
    const cwdKeys = mockExecCalls.map((c) => normKey(c.cwd));
    expect(cwdKeys).toContain(refRootKey);
    expect(cwdKeys.some((k) => k === normKey(mainRoot))).toBe(false);
  });

  it('git:stageAll 带 rootKey 在参考根暂存并可通过 hasStaged 验证', async () => {
    mockExecCalls.length = 0;
    const r = await gitRpc(makeProps('git:stageAll', [refRootKey]));
    expect(r).toMatchObject({ ok: true });
    // info 断言 add 子进程以参考根（或其 git 自报顶层）为 cwd 执行
    const addCall = mockExecCalls.find((c) => c.args.includes('add') && c.args.includes('-A'));
    if (!addCall) {
      throw new Error('未记录到 add 子进程调用');
    }
    expect([refRootKey, refTopKey]).toContain(normKey(addCall.cwd));
    const staged = await gitRpc(makeProps('git:hasStaged', [refRootKey]));
    expect(staged).toMatchObject({ ok: true, hasStaged: true });
  });

  it('git:commit 带 rootKey 在参考根提交（spawn 参数断言 + log 验证）', async () => {
    mockExecCalls.length = 0;
    const r = await gitRpc(makeProps('git:commit', ['test: rootKey commit', refRootKey]));
    expect(r).toMatchObject({ ok: true });
    // info 断言 commit 子进程以参考根（或其 git 自报顶层）为 cwd 执行
    const commitCall = mockExecCalls.find(
      (c) => c.args.includes('commit') && c.args.includes('-m'),
    );
    if (!commitCall) {
      throw new Error('未记录到 commit 子进程调用');
    }
    expect([refRootKey, refTopKey]).toContain(normKey(commitCall.cwd));
    const log = await execFileAsync('git', ['log', '-1', '--pretty=%s'], { cwd: refRoot });
    expect(log.stdout.trim()).toBe('test: rootKey commit');
  });

  it('git:push 带 rootKey 沿参考根上游推送成功', async () => {
    // info 先由测试自身建立上游，gitRpc push 沿用该上游（Everything up-to-date 亦算成功）
    await execFileAsync('git', ['push', '-u', 'origin', 'HEAD'], { cwd: refRoot });
    mockExecCalls.length = 0;
    const r = await gitRpc(makeProps('git:push', [refRootKey]));
    expect(r).toMatchObject({ ok: true });
    // info 断言 push 子进程以参考根（或其 git 自报顶层）为 cwd 执行
    const pushCall = mockExecCalls.find((c) => c.args.includes('push'));
    if (!pushCall) {
      throw new Error('未记录到 push 子进程调用');
    }
    expect([refRootKey, refTopKey]).toContain(normKey(pushCall.cwd));
  });

  it('未命中 rootKey 的各动作返回 unknown-root（与 statusForRoot 一致）', async () => {
    const missing = 'd:/definitely-nowhere';
    expect(await gitRpc(makeProps('git:status', [missing]))).toMatchObject({
      ok: false,
      error: 'unknown-root',
    });
    expect(await gitRpc(makeProps('git:stageAll', [missing]))).toMatchObject({
      ok: false,
      error: 'unknown-root',
    });
    expect(await gitRpc(makeProps('git:commit', ['msg', missing]))).toMatchObject({
      ok: false,
      error: 'unknown-root',
    });
    expect(await gitRpc(makeProps('git:push', [missing]))).toMatchObject({
      ok: false,
      error: 'unknown-root',
    });
    expect(await gitRpc(makeProps('git:hasStaged', [missing]))).toMatchObject({
      ok: false,
      error: 'unknown-root',
    });
  });

  it('参考根非 git 仓库时写动作按 statusForRoot 同款降级且不执行写操作', async () => {
    // info 防御性重注册 plain 目录为参考项目（幂等，避免跨用例顺序耦合）
    const mainKey = normKey(mainRoot);
    const plainKey = normKey(plainDir);
    const snapshot = workspaceStore.get(StoreStorageKey.IdeYunaWorkspaceStore) as {
      refsByProject?: Record<string, string[]>;
    };
    const refs = (snapshot.refsByProject?.[mainKey] ?? []).slice();
    if (!refs.some((p) => normKey(p) === plainKey)) {
      refs.push(plainDir);
    }
    workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
      root: mainRoot,
      recents: [mainRoot],
      refsByProject: { ...(snapshot.refsByProject ?? {}), [mainKey]: refs },
      untitledConfigPath: null,
    });
    mockExecCalls.length = 0;
    const r = await gitRpc(makeProps('git:stageAll', [plainKey]));
    expect(r).toMatchObject({ ok: true, isRepo: false });
    expect(typeof r.reason).toBe('string');
    expect((r.reason as string).length).toBeGreaterThan(0);
    // info 降级路径不得执行任何 git 写子进程
    expect(mockExecCalls.some((c) => c.args.includes('add'))).toBe(false);
  });

  it('缺省 rootKey 完全向后兼容：走主根现状语义且不触碰参考根', async () => {
    mockExecCalls.length = 0;
    const rStatus = await gitRpc(makeProps('git:status', []));
    const rStage = await gitRpc(makeProps('git:stageAll', []));
    const rCommit = await gitRpc(makeProps('git:commit', ['msg']));
    const rPush = await gitRpc(makeProps('git:push', []));
    // info 主根为普通目录（非 git）：沿用既有失败语义而非参考根降级
    expect(rStatus.ok).toBe(false);
    expect(rStage.ok).toBe(false);
    expect(rCommit.ok).toBe(false);
    expect(rPush.ok).toBe(false);
    expect(typeof rStage.error).toBe('string');
    expect((rStage.error as string).length).toBeGreaterThan(0);
    // info 无任何以参考根为 cwd 的子进程调用
    const cwdKeys = mockExecCalls.map((c) => normKey(c.cwd));
    expect(cwdKeys).not.toContain(refRootKey);
    expect(cwdKeys).not.toContain(refTopKey);
  });
});
