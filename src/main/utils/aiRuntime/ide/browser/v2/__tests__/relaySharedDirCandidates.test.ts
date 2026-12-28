/**
 * @jest-environment node
 */
// info 原生主机共享目录候选测试：由安装位置推导出的 userData 也参与发现文件查找

import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { resolveRelaySharedDir } from '../runtime';

const requireFromHere = createRequire(__filename);

/** 原生主机核心模块能力形状 */
interface HostCoreLike {
  /** 共享目录候选 */
  sharedDirCandidates: (
    env: NodeJS.ProcessEnv,
    platform: string,
    home: string,
    extraDirs?: string[],
  ) => string[];
  /** 发现文件候选 */
  discoveryFileCandidates: (options: Record<string, unknown>) => string[];
  /** 读取 relay 发现 */
  readDiscovery: (
    options: Record<string, unknown>,
  ) => { ok: boolean; info?: Record<string, unknown>; path?: string };
  /** 读取侧栏对话发现 */
  readPanelChatDiscovery: (
    options: Record<string, unknown>,
  ) => { ok: boolean; info?: Record<string, unknown>; path?: string };
}

/** 原始主机核心模块（直接加载打包资源中的脚本） */
const hostCore = requireFromHere(
  path.join(
    process.cwd(),
    'resources',
    'browser-relay',
    'native-host',
    'host-core.js',
  ),
) as HostCoreLike;

/** 测试用临时根目录 */
let tempRoot = '';

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-relay-shared-'));
});

afterEach(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe('原生主机共享目录候选', () => {
  it('设置 YUNA_USER_DATA_DIR 后共享发现目录跟随该目录', () => {
    expect(
      resolveRelaySharedDir({
        env: { YUNA_USER_DATA_DIR: path.join(tempRoot, 'yuna_database') },
        platform: 'win32',
        home: tempRoot,
      }),
    ).toBe(path.join(tempRoot, 'yuna_database'));
  });

  it('附加候选目录参与共享目录与发现文件候选', () => {
    const dirs = hostCore.sharedDirCandidates({}, 'win32', tempRoot, [tempRoot]);
    expect(dirs).toContain(tempRoot);

    const files = hostCore.discoveryFileCandidates({
      env: {},
      platform: 'win32',
      home: tempRoot,
      extraSharedDirs: [tempRoot],
    });
    expect(files).toContain(
      path.join(tempRoot, 'browser-relay', 'relay-endpoint.json'),
    );
  });

  it('附加候选目录里的 relay 发现可以被读到', () => {
    const shared = path.join(tempRoot, 'yuna_database');
    fs.mkdirSync(path.join(shared, 'browser-relay'), { recursive: true });
    fs.writeFileSync(
      path.join(shared, 'browser-relay', 'relay-endpoint.json'),
      JSON.stringify({
        protocolVersion: 1,
        port: 54321,
        token: 'relay-token',
        pid: process.pid,
        updatedAt: Date.now(),
      }),
    );

    const result = hostCore.readDiscovery({
      env: {},
      platform: 'win32',
      home: tempRoot,
      extraSharedDirs: [shared],
      now: Date.now(),
    });

    expect(result.ok).toBe(true);
    expect(result.info).toMatchObject({ port: 54321, token: 'relay-token' });
  });

  it('附加候选目录里的侧栏对话发现可以被读到', () => {
    const shared = path.join(tempRoot, 'yuna_database');
    fs.mkdirSync(path.join(shared, 'browser-relay'), { recursive: true });
    fs.writeFileSync(
      path.join(shared, 'browser-relay', 'panel-chat-endpoint.json'),
      JSON.stringify({ port: 54322, token: 'panel-token' }),
    );

    const result = hostCore.readPanelChatDiscovery({
      env: {},
      platform: 'win32',
      home: tempRoot,
      extraSharedDirs: [shared],
    });

    expect(result.ok).toBe(true);
    expect(result.info).toMatchObject({ port: 54322, token: 'panel-token' });
  });
});
