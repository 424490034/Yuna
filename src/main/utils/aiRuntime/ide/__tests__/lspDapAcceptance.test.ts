/**
 * @jest-environment node
 */
/**
 * LSP/DAP 真实适配器验收（L12）
 *
 * 使用本机真实语言服务器与 debugpy：初始化、补全、断线重连、入口暂停、
 * 求值、终止与无残留进程；缺少真实工具时整组明确跳过。
 */
import { describe, expect, it } from '@jest/globals';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CompletionRequest,
  DidOpenTextDocumentNotification,
  type InitializeParams,
} from 'vscode-languageserver-protocol';

import { dapSessionManager } from '../dap/dapSessionManager';
import { resolveExecutable } from '../dap/dapAdapters';
import { LspJsonRpcClient } from '../lsp/lspJsonRpcClient';
import { countProcesses } from './helpers/processProbe';

/** 探测本机语言服务器可执行文件 */
const LSP_BIN = ['typescript-language-server', 'pylsp', 'clangd']
  .map((command) => resolveExecutable(command))
  .find((resolved): resolved is string => typeof resolved === 'string');

/** Windows 命令包装对应的实际 CLI 入口 */
const LSP_ENTRY =
  LSP_BIN && LSP_BIN.toLowerCase().endsWith('.cmd')
    ? path.join(
        path.dirname(LSP_BIN),
        'node_modules',
        'typescript-language-server',
        'lib',
        'cli.mjs',
      )
    : null;

/** 可直接启动的命令与参数 */
const LSP_COMMAND = LSP_ENTRY && existsSync(LSP_ENTRY) ? process.execPath : LSP_BIN;
/** 语言服务器启动参数 */
const LSP_ARGS = LSP_ENTRY && existsSync(LSP_ENTRY) ? [LSP_ENTRY, '--stdio'] : ['--stdio'];

/** 真实 LSP 服务器用例分组 */
const lspDescribe = LSP_COMMAND ? describe : describe.skip;

/** 探测 debugpy 是否可用于真实 DAP 适配器 */
const HAS_DEBUGPY = (() => {
  try {
    execFileSync('python', ['-c', 'import debugpy'], { stdio: 'ignore', timeout: 15_000 });
    return true;
  } catch {
    return false;
  }
})();

/** 真实 DAP 适配器用例分组 */
const dapDescribe = HAS_DEBUGPY ? describe : describe.skip;

describe('L12 DAP 权限门禁', () => {
  it('未经审批拒绝拉起调试进程', async () => {
    await expect(
      dapSessionManager.launch({
        threadId: 'l12-denied',
        program: 'missing.py',
        cwd: os.tmpdir(),
      }),
    ).rejects.toThrow('DAP 启动需要用户审批');
    expect(dapSessionManager.getActiveSession('l12-denied')).toBeNull();
  });
});

dapDescribe('L12 DAP 真实适配器', () => {
  /** 会话线程标识 */
  const threadId = 'l12-debugpy';

  afterAll(async () => {
    await dapSessionManager.terminateAll();
  });

  it('启动到入口暂停、求值、终止且不残留调试进程', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-l12-dap-'));
    const program = path.join(root, 'sample.py');
    await fs.writeFile(program, 'value = 41\nvalue += 1\nprint("done")\n', 'utf8');
    try {
      const launched = await dapSessionManager.launch({
        threadId,
        program,
        cwd: root,
        processApproved: true,
        customAdapter: { command: 'python', args: ['-m', 'debugpy.adapter'] },
        launchArgs: { request: 'launch', justMyCode: false, stopOnEntry: true },
        timeoutMs: 60_000,
      });
      expect(launched.state).toBe('stopped');
      expect(countProcesses('python.exe', root)).toBeGreaterThanOrEqual(1);

      const evaluated = await dapSessionManager.evaluate(
        '1 + 1',
        launched.frameId,
        'repl',
        threadId,
      );
      expect(String(evaluated?.result)).toContain('2');

      await dapSessionManager.terminate(threadId);
      expect(dapSessionManager.getActiveSession(threadId)).toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      expect(countProcesses('python.exe', root)).toBe(0);
    } finally {
      await dapSessionManager.terminate(threadId).catch(() => undefined);
      await fs.rm(root, { recursive: true, force: true });
    }
  }, 120_000);
});

lspDescribe('L12 真实语言服务器', () => {
  it('初始化、打开文档、补全请求与断线重连均可用', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-l12-lsp-'));
    const source = "const message = 'hi';\nmessage.\n";
    const file = path.join(root, 'demo.ts');
    await fs.writeFile(file, source, 'utf8');
    const uri = pathToFileURL(file).toString();
    const initParams: InitializeParams = {
      processId: process.pid,
      rootUri: pathToFileURL(root).toString(),
      capabilities: {
        workspace: { workspaceFolders: true, configuration: true },
        textDocument: { synchronization: {}, completion: {} },
      },
      clientInfo: { name: 'yuna-l12' },
    };
    const createClient = () =>
      new LspJsonRpcClient({
        serverId: 'typescript',
        command: LSP_COMMAND!,
        args: LSP_ARGS,
        cwd: root,
        requestTimeoutMs: 20_000,
      });

    const first = createClient();
    try {
      const capabilities = await first.start(initParams);
      expect(capabilities.completionProvider).toBeDefined();
      await first.notify(DidOpenTextDocumentNotification.type, {
        textDocument: { uri, languageId: 'typescript', version: 1, text: source },
      });
      const completion = await first.request(
        CompletionRequest.type,
        { textDocument: { uri }, position: { line: 1, character: 8 } },
        20_000,
      );
      expect(completion).not.toBeNull();
      await first.stop();
      expect(countProcesses('node.exe', 'typescript-language-server')).toBe(0);

      const second = createClient();
      const reconnected = await second.start(initParams);
      expect(reconnected.completionProvider).toBeDefined();
      await second.stop();
    } finally {
      await first.stop().catch(() => undefined);
      await fs.rm(root, { recursive: true, force: true });
    }
  }, 90_000);
});
