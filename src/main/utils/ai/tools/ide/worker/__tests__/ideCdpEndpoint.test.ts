// info IDE 渲染进程 CDP 入口解析测试：合法端口文件、缺文件与非法内容。

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { resolveIdeCdpEndpoint } from '../ideCdpEndpoint';

describe('ideCdpEndpoint', () => {
  // info 临时 userData 目录（每个用例独立）
  let tempDir: string;
  // info 用例前的环境变量快照（用例结束后恢复）
  let previousUserDataDir: string | undefined;

  beforeEach(() => {
    previousUserDataDir = process.env.YUNA_USER_DATA_DIR;
    tempDir = mkdtempSync(path.join(tmpdir(), 'yuna-ide-cdp-'));
    process.env.YUNA_USER_DATA_DIR = tempDir;
  });

  afterEach(() => {
    if (previousUserDataDir === undefined) {
      delete process.env.YUNA_USER_DATA_DIR;
    } else {
      process.env.YUNA_USER_DATA_DIR = previousUserDataDir;
    }
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('合法端口文件返回回环端点', () => {
    writeFileSync(path.join(tempDir, 'DevToolsActivePort'), '51234\n/devtools/browser/abcd\n');
    expect(resolveIdeCdpEndpoint()).toBe('http://127.0.0.1:51234');
  });

  it('端口文件缺失时返回 null', () => {
    expect(resolveIdeCdpEndpoint()).toBeNull();
  });

  it('端口内容非法时返回 null', () => {
    writeFileSync(path.join(tempDir, 'DevToolsActivePort'), 'not-a-port\n');
    expect(resolveIdeCdpEndpoint()).toBeNull();
  });

  it('端口超出取值范围时返回 null', () => {
    writeFileSync(path.join(tempDir, 'DevToolsActivePort'), '70000\n');
    expect(resolveIdeCdpEndpoint()).toBeNull();
  });

  it('未注入 userData 目录时返回 null', () => {
    delete process.env.YUNA_USER_DATA_DIR;
    expect(resolveIdeCdpEndpoint()).toBeNull();
  });
});
