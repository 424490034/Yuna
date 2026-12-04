/**
 * @jest-environment node
 */
// info 原生宿主会话模式测试：历史会话列表、resume 命中/未知/过期、旧版降级、畸形帧与安装回滚回归

import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

import {
  installRelayNativeHost,
  rollbackRelayNativeHost,
  upgradeRelayNativeHost,
  type RelayNativeHostBrowser,
  type RelayNativeHostRegistry,
} from '../nativeHost';

const requireFromHere = createRequire(__filename);

/** 历史会话条目 */
interface PastSession {
  path: string;
  id: string;
  cwd: string;
  title: string | null;
  prompt: string;
  modified: number;
}

/** 会话恢复选择结果 */
interface ResumeSelection {
  ok: boolean;
  session?: PastSession;
  fallback?: string;
}

/** 原生主机核心脚本接口 */
interface HostCore {
  DEFAULT_SESSION_MAX_AGE_MS: number;
  resolveSessionCwd(value: unknown, options?: { home?: string }): string | null;
  validateSessionPath(value: unknown, options?: { home?: string }): string | null;
  isPastSession(value: unknown): boolean;
  normalizePastSessions(value: unknown): PastSession[];
  listPastSessions(value: unknown, cwds: string[]): PastSession[];
  selectSessionResume(input: {
    sessions?: unknown;
    resumeId?: unknown;
    now?: number;
    maxAgeMs?: number;
  }): ResumeSelection;
  buildSessionOpen(input: Record<string, unknown>): {
    message: Record<string, unknown>;
    fallback?: string;
  };
  negotiateSessionCapabilities(hello: unknown): { pastSessions: boolean; resume: boolean };
  parseLauncherConfig(content: unknown): { node?: string; runAsNode?: boolean } | null;
  buildSessionLaunchArgs(options: { resume?: string }): string[];
  createFrameDecoder(options?: { maxBytes?: number }): {
    push(chunk: Buffer): unknown[];
    pending(): number;
  };
  isToHostMessage(value: unknown): boolean;
}

/** 主机脚本路径 */
const HOST_SCRIPT = path.resolve(
  process.cwd(),
  'resources',
  'browser-relay',
  'native-host',
  'host.mjs',
);

/** 加载原生主机核心脚本 */
function loadHostCore(): HostCore {
  return requireFromHere(
    path.resolve(process.cwd(), 'resources', 'browser-relay', 'native-host', 'host-core.js'),
  ) as HostCore;
}

/** 构造历史会话 */
function makeSession(
  id: string,
  cwd: string,
  modified: number,
  sessionPath = path.join(os.tmpdir(), 'sessions', `${id}.json`),
): PastSession {
  return { path: sessionPath, id, cwd, title: null, prompt: 'hello', modified };
}

/** 记录注册表写入的测试适配器 */
function createRegistry(): RelayNativeHostRegistry & {
  writes: { browser: RelayNativeHostBrowser; manifestPath: string }[];
} {
  const writes: { browser: RelayNativeHostBrowser; manifestPath: string }[] = [];
  return {
    writes,
    write: async (browser, manifestPath) => {
      writes.push({ browser, manifestPath });
      return true;
    },
    delete: async () => true,
  };
}

/** 创建原生主机源目录 */
async function createSource(root: string, coreContent: string): Promise<string> {
  await mkdir(root, { recursive: true });
  await writeFile(path.join(root, 'host.mjs'), 'console.log("host");\n', 'utf8');
  await writeFile(path.join(root, 'host-core.js'), coreContent, 'utf8');
  return root;
}

describe('原生宿主历史会话列表', () => {
  const core = loadHostCore();

  it('按路径去重保留最新并丢弃畸形条目', () => {
    const sharedPath = path.join(os.tmpdir(), 'sessions', 'shared.json');
    const sessions = [
      makeSession('old', '/work/a', 10, sharedPath),
      makeSession('new', '/work/a', 30, sharedPath),
      makeSession('other', '/work/b', 20),
      { path: '', id: 'bad', cwd: '/work/a', title: null, prompt: '', modified: 1 },
      { path: sharedPath, id: 'bad-title', cwd: '/work/a', title: 3, prompt: '', modified: 2 },
      { path: '/sessions/\u0000bad.json', id: 'bad-control', cwd: '/work/a', title: null, prompt: '', modified: 2 },
    ];
    const normalized = core.normalizePastSessions(sessions);
    expect(normalized.map((item) => item.id)).toEqual(['new', 'other']);
    expect(core.normalizePastSessions(undefined)).toEqual([]);
    expect(core.isPastSession({ path: '/p', id: 'i', cwd: 'c', title: 3, prompt: '', modified: 1 })).toBe(
      false,
    );
  });

  it('按目录过滤且空目录返回空列表', () => {
    const sessions = [makeSession('a1', '/work/a', 10), makeSession('b1', '/work/b', 20)];
    expect(core.listPastSessions(sessions, ['/work/a']).map((item) => item.id)).toEqual(['a1']);
    expect(core.listPastSessions(sessions, [])).toEqual([]);
  });
});

describe('原生宿主会话恢复', () => {
  const core = loadHostCore();
  const sessions = [makeSession('s1', '/work/a', 1000), makeSession('s2', '/work/b', 2000)];

  it('有效 resume 命中会话', () => {
    const selection = core.selectSessionResume({ sessions, resumeId: 's1', now: 1500 });
    expect(selection.ok).toBe(true);
    expect(selection.session?.id).toBe('s1');
    const opened = core.buildSessionOpen({
      cwd: '/work/a',
      extensionId: 'ext',
      resume: 's1',
      sessions,
      now: 1500,
    });
    expect(opened.message.resume).toBe(sessions[0].path);
    expect(opened.fallback).toBeUndefined();
  });

  it('未知与过期会话回退为新建', () => {
    expect(core.selectSessionResume({ sessions, resumeId: 'missing', now: 1500 })).toEqual({
      ok: false,
      fallback: 'unknown-session',
    });
    expect(
      core.selectSessionResume({ sessions, resumeId: 's1', now: 5000, maxAgeMs: 1000 }),
    ).toEqual({ ok: false, fallback: 'expired-session' });
    const expired = core.buildSessionOpen({
      cwd: '/work/a',
      extensionId: 'ext',
      resume: 's1',
      sessions,
      now: 5000,
      maxAgeMs: 1000,
    });
    expect(expired.message.resume).toBeUndefined();
    expect(expired.fallback).toBe('expired-session');
  });

  it('旧版未提供历史列表时保持 resume 透传', () => {
    const opened = core.buildSessionOpen({
      cwd: '/work/a',
      extensionId: 'ext',
      resume: sessions[0].path,
    });
    expect(opened.message.resume).toBe(sessions[0].path);
    expect(opened.fallback).toBeUndefined();
  });

  it('旧版 relay 缺少能力字段时降级为不支持', () => {
    expect(core.negotiateSessionCapabilities(undefined)).toEqual({
      pastSessions: false,
      resume: false,
    });
    expect(core.negotiateSessionCapabilities({ pastSessionsProtocol: 1 })).toEqual({
      pastSessions: true,
      resume: false,
    });
    expect(
      core.negotiateSessionCapabilities({ pastSessionsProtocol: 1, sessionResumeProtocol: 1 }),
    ).toEqual({ pastSessions: true, resume: true });
  });
});

describe('原生宿主会话路径与启动', () => {
  const core = loadHostCore();

  it('拒绝相对路径、URL、控制字符与越权片段', () => {
    const home = os.tmpdir();
    expect(core.validateSessionPath('sessions/a.json', { home })).toBeNull();
    expect(core.validateSessionPath('file:///sessions/a.json', { home })).toBeNull();
    expect(core.validateSessionPath('/sessions/\u0000a.json', { home })).toBeNull();
    expect(core.validateSessionPath('/sessions/../secret.json', { home })).toBeNull();
    expect(core.validateSessionPath('', { home })).toBeNull();
    expect(core.validateSessionPath(1, { home })).toBeNull();
    const valid = core.validateSessionPath(path.join(home, 'sessions', 'a.json'), { home });
    expect(valid).toBe(path.normalize(path.join(home, 'sessions', 'a.json')));
  });

  it('展开主目录并可回退到主目录', () => {
    const home = os.tmpdir();
    expect(core.resolveSessionCwd('', { home })).toBe(path.resolve(home));
    expect(core.resolveSessionCwd('~', { home })).toBe(path.resolve(home));
    expect(core.resolveSessionCwd('~/work', { home })).toBe(path.resolve(path.join(home, 'work')));
    expect(core.resolveSessionCwd('bad\u0000cwd', { home })).toBeNull();
  });

  it('解析启动器配置并构造安全启动参数', () => {
    expect(core.parseLauncherConfig('node=C:\\Program Files\\Yuna\\Yuna.exe\nrunAsNode=1\n')).toEqual({
      node: 'C:\\Program Files\\Yuna\\Yuna.exe',
      runAsNode: true,
    });
    expect(core.parseLauncherConfig('runAsNode=0\n')).toEqual({ runAsNode: false });
    expect(core.parseLauncherConfig('')).toBeNull();
    expect(core.parseLauncherConfig(undefined)).toBeNull();
    expect(core.buildSessionLaunchArgs({})).toEqual([]);
    expect(core.buildSessionLaunchArgs({ resume: '/sessions/s1.json' })).toEqual([
      '--yuna-browser-resume=/sessions/s1.json',
    ]);
  });

  it('主机脚本不再拒绝会话模式且接入启动参数', async () => {
    const source = await readFile(HOST_SCRIPT, 'utf8');
    expect(source).not.toContain('不支持会话模式');
    expect(source).toContain('handleOpen');
    expect(source).toContain('buildSessionLaunchArgs');
  });
});

describe('原生宿主畸形帧', () => {
  const core = loadHostCore();

  it('拒绝零长度与非法 JSON 帧', () => {
    expect(() => core.createFrameDecoder({}).push(Buffer.alloc(4))).toThrow('消息长度不合法');
    const invalidJson = Buffer.alloc(6);
    invalidJson.writeUInt32LE(2, 0);
    invalidJson.write('{{', 4, 'utf8');
    expect(() => core.createFrameDecoder({}).push(invalidJson)).toThrow('消息不是合法 JSON');
  });

  it('拒绝畸形 open 与越权字段', () => {
    expect(core.isToHostMessage({ t: 'open', cwd: '/work/a', extensionId: 'ext' })).toBe(true);
    expect(
      core.isToHostMessage({ t: 'open', cwd: '/work/a', extensionId: 'ext', resume: 'r1' }),
    ).toBe(true);
    expect(
      core.isToHostMessage({ t: 'open', cwd: '/work/a', extensionId: 'ext', resume: 1 }),
    ).toBe(false);
    expect(core.isToHostMessage({ t: 'open', cwd: '/work/a' })).toBe(false);
    expect(core.isToHostMessage({ t: 'open', cwd: '', extensionId: 'ext' })).toBe(true);
  });
});

describe('原生宿主安装与回滚回归', () => {
  let tempRoot = '';
  let sourceDir = '';
  let installDir = '';
  let home = '';
  let configHome = '';
  let backupRoot = '';

  beforeEach(async () => {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), 'yuna-native-session-'));
    sourceDir = path.join(tempRoot, 'source');
    installDir = path.join(tempRoot, 'userData', 'browser-relay', 'native-host');
    home = path.join(tempRoot, 'home');
    configHome = path.join(tempRoot, 'config');
    backupRoot = path.join(tempRoot, 'userData', 'browser-relay', 'native-host-backups');
  });

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true });
  });

  it('安装复制核心脚本，升级备份后可回滚到旧版本', async () => {
    await createSource(sourceDir, 'module.exports = { version: "old" };\n');
    const registry = createRegistry();
    const installed = await installRelayNativeHost({
      chromiumExtensionIds: ['a'.repeat(32)],
      sourceDir,
      installDir,
      home,
      configHome,
      platform: 'win32',
      executablePath: 'C:\\Program Files\\Yuna\\Yuna.exe',
      registry,
    });
    expect(installed.ok).toBe(true);
    expect(await readFile(path.join(installDir, 'host-core.js'), 'utf8')).toContain('old');

    const nextSource = path.join(tempRoot, 'next');
    await createSource(nextSource, 'module.exports = { version: "new" };\n');
    const upgraded = await upgradeRelayNativeHost({
      chromiumExtensionIds: ['b'.repeat(32)],
      sourceDir: nextSource,
      installDir,
      home,
      configHome,
      platform: 'win32',
      executablePath: 'C:\\Program Files\\Yuna\\Yuna.exe',
      backupRoot,
      registry,
    });
    expect(upgraded.ok).toBe(true);
    expect(await readFile(path.join(installDir, 'host-core.js'), 'utf8')).toContain('new');

    const restoredRegistry = createRegistry();
    const rolledBack = await rollbackRelayNativeHost({
      installDir,
      home,
      configHome,
      platform: 'win32',
      backupRoot,
      registry: restoredRegistry,
    });
    expect(rolledBack.ok).toBe(true);
    expect(await readFile(path.join(installDir, 'host-core.js'), 'utf8')).toContain('old');
    expect(restoredRegistry.writes.length).toBeGreaterThan(0);
  });
});
