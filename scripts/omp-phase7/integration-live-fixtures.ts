/**
 * 七期联调夹具：能力设置、受控仓库、本地 HTTP 下载服务与 WebKit 宿主副本。
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import {
  DEFAULT_PHASE7_CAPABILITY_SETTINGS,
  type Phase7CapabilitySettings,
} from '../../src/shared/ide/capabilityPhase7Settings';

/** 启用联调所需能力 */
export function createSettings(): Phase7CapabilitySettings {
  return {
    ...DEFAULT_PHASE7_CAPABILITY_SETTINGS,
    eval: { ...DEFAULT_PHASE7_CAPABILITY_SETTINGS.eval, enabled: true },
    webkit: {
      ...DEFAULT_PHASE7_CAPABILITY_SETTINGS.webkit,
      installPolicy: 'on-demand',
      allowDowngrade: true,
    },
    proTools: { enabled: true },
    predict: { ...DEFAULT_PHASE7_CAPABILITY_SETTINGS.predict, enabled: true },
    tiny: { ...DEFAULT_PHASE7_CAPABILITY_SETTINGS.tiny, networkEnabled: true },
    spotlight: { ...DEFAULT_PHASE7_CAPABILITY_SETTINGS.spotlight, enabled: true },
    ovnfs: { ...DEFAULT_PHASE7_CAPABILITY_SETTINGS.ovnfs, enabled: true },
  };
}

/** 创建受控工作区 */
export function createWorkspace(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-phase7-integration-'));
  for (const name of ['repo', 'downloads', 'webkit-src', 'webkit-install']) {
    fs.mkdirSync(path.join(root, name), { recursive: true });
  }
  fs.writeFileSync(path.join(root, 'repo', 'hello.txt'), 'hello phase7\n');
  fs.writeFileSync(path.join(root, 'repo', 'README.md'), '# Phase7 Integration\n');
  fs.writeFileSync(path.join(root, 'repo', 'slow.js'), 'setTimeout(() => {}, 5000);\n');
  execFileSync('git', ['init', '-q'], { cwd: path.join(root, 'repo') });
  execFileSync('git', ['config', 'user.email', 'phase7@example.invalid'], { cwd: path.join(root, 'repo') });
  execFileSync('git', ['config', 'user.name', 'Phase7 Integration'], { cwd: path.join(root, 'repo') });
  execFileSync('git', ['add', '.'], { cwd: path.join(root, 'repo') });
  execFileSync('git', ['commit', '-q', '-m', 'fixture: init'], { cwd: path.join(root, 'repo') });
  fs.copyFileSync(process.execPath, path.join(root, 'webkit-src', 'ABHost.exe'));
  fs.copyFileSync(process.execPath, path.join(root, 'repo', 'node.exe'));
  fs.copyFileSync(process.execPath, path.join(root, 'repo', 'markit.exe'));
  return root;
}

/** 启动本地下载夹具 */
export const FIXTURE_MODEL_CONTENT = Buffer.from('{"name":"fixture-model"}\n');

/** 夹具模型 SHA-256 */
export const FIXTURE_MODEL_SHA256 = createHash('sha256').update(FIXTURE_MODEL_CONTENT).digest('hex');

/** 启动本地下载夹具 */
export async function startFixtureServer(): Promise<{
  url: string;
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const payload = Buffer.alloc(64 * 1024, 0x41);
  const server = http.createServer((request, response) => {
    if (request.url === '/fixture.bin') {
      response.writeHead(200, {
        'content-type': 'application/octet-stream',
        'content-length': String(payload.length),
      });
      response.end(payload);
      return;
    }
    if (request.url === '/model.json') {
      response.writeHead(200, {
        'content-type': 'application/json',
        'content-length': String(FIXTURE_MODEL_CONTENT.length),
      });
      response.end(FIXTURE_MODEL_CONTENT);
      return;
    }
    response.writeHead(404);
    response.end('not found');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}/fixture.bin`,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
