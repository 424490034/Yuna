/**
 * gitRpc statusForRoot 测试 — 参考项目只读 git 状态探测（文件树徽标数据源）。
 *
 * 覆盖：git 仓库参考根返回变更、非 git 目录降级 isRepo:false（不报错）、
 * 未知 rootKey 拒绝、main 键等价主根 status 语义。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

// info 必须先于 gitRpc 依赖链执行（undici 7 需要 MessagePort 全局）
import './helpers/messagePortPolyfill';

import gitRpc from '../gitRpc';
import { workspaceStore } from '../workspaceSnapshot';
import { StoreStorageKey } from '../../../../../consts';

const execFileAsync = promisify(execFile);

type Props = Parameters<typeof gitRpc>[0];

let mainRoot = '';
let refRoot = '';
let plainDir = '';
let refRootKey = '';

/** 构造 RPC 入参 */
function makeProps(action: string, args: unknown[]): Props {
  return {
    requestBody: { body: { action, args, yunaWinId: 'win-test' } },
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
