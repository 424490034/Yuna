/**
 * 七期联调用例：覆盖 Eval、下载、搜索、预测、进程、PTY、OVNFS、WebKit 与健康探测。
 */

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Phase7RuntimeDomain } from '../../src/main/utils/nodeServer/server/ideAsync/phase7Runtime/types';
import {
  assert,
  dataOf,
  rpc,
  runCase,
  waitDownload,
  type IntegrationCaseResult,
  type IntegrationContext,
} from './integration-live-support';
import { runExtraCases } from './integration-live-extra-cases';

/** 执行全部联调用例 */
export async function runIntegrationCases(
  context: IntegrationContext,
): Promise<IntegrationCaseResult[]> {
  const { settings, workspace, repo, allowedRoots } = context;
  const cases: IntegrationCaseResult[] = [];

  cases.push(await runCase('eval.run.js', async () => {
    const response = await rpc(context, 'eval', 'run', {
      settings: settings.eval,
      baseDir: repo,
      code: 'console.log("eval-console-ok"); 6 * 7',
    });
    const data = dataOf(response);
    assert(JSON.stringify(data).includes('42'), 'eval output does not contain 42');
    assert(JSON.stringify(data).includes('eval-console-ok'), 'eval output does not contain console text');
    return 'JS 输出包含 console 文本与 42';
  }));

  cases.push(await runCase('eval.run.python', async () => {
    const response = await rpc(context, 'eval', 'run', {
      settings: { ...settings.eval, language: 'python' },
      baseDir: repo,
      code: 'print(6 * 7)',
    });
    assert(JSON.stringify(dataOf(response)).includes('42'), 'python output does not contain 42');
    return 'Python 输出包含 42';
  }));

  cases.push(await runCase('downloads.start', async () => {
    const rootDir = path.join(workspace, 'downloads');
    const response = await rpc(context, 'downloads', 'start', {
      rootDir,
      url: context.fixtureUrl,
      destPath: 'fixture.bin',
      maxBytes: 1024 * 1024,
      timeoutMs: 10_000,
    });
    const task = dataOf(response).task as Record<string, unknown>;
    const finished = await waitDownload(context, rootDir, String(task.id));
    assert(finished.status === 'completed', `download status: ${String(finished.status)}`);
    assert(fs.statSync(path.join(rootDir, 'fixture.bin')).size === 64 * 1024, 'download size mismatch');
    return '下载 64 KiB 并校验文件大小';
  }));

  cases.push(await runCase('spotlight.query', async () => {
    const response = await rpc(context, 'spotlight', 'query', {
      root: repo,
      query: 'hello',
      policy: { enabled: true },
    });
    assert(JSON.stringify(dataOf(response)).includes('hello.txt'), 'spotlight did not match hello.txt');
    return '本地查询命中 hello.txt';
  }));

  cases.push(await runCase('predict.lifecycle', async () => {
    dataOf(await rpc(context, 'predict', 'start', { enabled: true, method: 'ngram' }));
    dataOf(await rpc(context, 'predict', 'complete', { before: 'hello ph', prefix: 'ph' }));
    dataOf(await rpc(context, 'predict', 'feedback', {
      before: 'hello ',
      suggestion: 'phase7',
      accepted: true,
    }));
    dataOf(await rpc(context, 'predict', 'sync', { texts: ['hello phase7'] }));
    dataOf(await rpc(context, 'predict', 'stop'));
    return '启动、补全、反馈、同步、停止';
  }));

  cases.push(await runCase('launch.process', async () => {
    const start = await rpc(context, 'launch', 'start', {
      providerId: 'node',
      executable: path.join(repo, 'node.exe'),
      cwd: repo,
      allowedRoots,
      args: ['-e', 'console.log("launch-ok")'],
      timeoutMs: 10_000,
      owner: 'phase7-integration',
    });
    dataOf(start);
    await new Promise((resolve) => setTimeout(resolve, 800));
    const list = await rpc(context, 'launch', 'list', { owner: 'phase7-integration' });
    assert(JSON.stringify(dataOf(list)).includes('launch-ok'), 'launch stdout missing launch-ok');
    return '进程输出包含 launch-ok';
  }));

  cases.push(await runCase('launch.pty', async () => {
    const start = await rpc(context, 'launch', 'ptyStart', {
      enabled: true,
      providerId: 'powershell',
      cwd: repo,
      allowedRoots,
      cols: 80,
      rows: 24,
      owner: 'phase7-integration',
    });
    const session = dataOf(start).session as Record<string, unknown>;
    const sessionId = String(session.sessionId);
    await rpc(context, 'launch', 'ptyWrite', {
      enabled: true,
      owner: 'phase7-integration',
      sessionId,
      data: 'echo pty-ok\r',
    });
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const output = await rpc(context, 'launch', 'ptyOutput', {
      enabled: true,
      owner: 'phase7-integration',
      sessionId,
      maxChars: 32768,
    });
    assert(String(dataOf(output).output).includes('pty-ok'), 'pty output missing pty-ok');
    await rpc(context, 'launch', 'ptyResize', {
      enabled: true,
      owner: 'phase7-integration',
      sessionId,
      cols: 100,
      rows: 30,
    });
    dataOf(await rpc(context, 'launch', 'ptyStop', {
      enabled: true,
      owner: 'phase7-integration',
      sessionId,
    }));
    return 'PTY 写入、读取、调整尺寸、停止';
  }));

  cases.push(await runCase('ovnfs.workspace', async () => {
    const taskId = `task-${randomUUID()}`;
    const policy = {
      enabled: false,
      allowedRoots,
      accessMode: 'write',
      maxFileSizeBytes: 5 * 1024 * 1024,
      allowNetwork: false,
    };
    const prepared = dataOf(await rpc(context, 'ovnfs', 'prepare', {
      taskId,
      mainRoot: repo,
      policy,
      ovnfsAvailable: false,
      worktreeAvailable: true,
    }));
    assert(prepared.ok === true, 'ovnfs prepare failed');
    const read = dataOf(await rpc(context, 'ovnfs', 'read', { taskId, relativePath: 'hello.txt' }));
    assert(String(read.text).includes('hello phase7'), 'ovnfs read mismatch');
    dataOf(await rpc(context, 'ovnfs', 'write', { taskId, relativePath: 'note.txt', content: 'note-ok' }));
    const listed = dataOf(await rpc(context, 'ovnfs', 'list', { taskId, maxEntries: 50 }));
    assert(JSON.stringify(listed).includes('note.txt'), 'ovnfs list missing note.txt');
    dataOf(await rpc(context, 'ovnfs', 'release', { taskId, success: true }));
    return 'worktree 后端准备、读取、释放';
  }));

  cases.push(await runCase('webkit.install', async () => {
    const installDir = path.join(workspace, 'webkit-install');
    const sourceDir = path.join(workspace, 'webkit-src');
    dataOf(await rpc(context, 'webkit', 'install', { installDir, sourceDir, force: true }));
    const status = dataOf(await rpc(context, 'webkit', 'status', { installDir }));
    assert(status.available === true, 'webkit host not available after install');
    return '夹具宿主安装并探测可用';
  }));

  cases.push(await runCase('readonly.status', async () => {
    dataOf(await rpc(context, 'tiny', 'list'));
    dataOf(await rpc(context, 'proTools', 'status'));
    return 'Tiny 列表与专业工具状态可读';
  }));

  cases.push(await runCase('runtime.health', async () => {
    const domains: Phase7RuntimeDomain[] = [
      'eval', 'webkit', 'proTools', 'downloads', 'launch',
      'ovnfs', 'predict', 'tiny', 'spotlight',
    ];
    const results = await Promise.all(domains.map((domain) => rpc(context, domain, 'health')));
    assert(results.every((result) => result.ok), 'health action failed');
    return '九个运行域 health 均返回成功';
  }));

  cases.push(...await runExtraCases(context));

  return cases;
}
