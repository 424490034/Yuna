/**
 * executorAdapter 单测 — cleanse 真实执行器（子代理修复 + 检查器验证）
 * 全程注入 fake 子代理派发与子进程执行，不起真实模型/二进制。
 */

import { createCleanseRepairExecutor } from '../executorAdapter';
import { createCommandVerifyRunner, requiresShellExecution } from '../executorAdapter';
import path from 'node:path';
import type { CleanseRepairBatch } from '../types';

/** 构造单批（两组文件诊断） */
function makeBatch(): CleanseRepairBatch {
  return {
    index: 2,
    groups: [
      {
        file: 'src/a.ts',
        weight: 1,
        diagnostics: [
          { checker: 'tsc', file: 'src/a.ts', line: 1, rule: 'TS2322', severity: 'error', message: '类型不匹配', language: 'typescript' },
        ],
      },
      {
        file: 'src/b.ts',
        weight: 1,
        diagnostics: [
          { checker: 'eslint', file: 'src/b.ts', line: 3, rule: 'no-unused-vars', severity: 'warning', message: '未使用变量', language: 'typescript' },
        ],
      },
    ],
    diagnostics: [
      { checker: 'tsc', file: 'src/a.ts', line: 1, rule: 'TS2322', severity: 'error', message: '类型不匹配', language: 'typescript' },
      { checker: 'eslint', file: 'src/b.ts', line: 3, rule: 'no-unused-vars', severity: 'warning', message: '未使用变量', language: 'typescript' },
    ],
    diagnosticCount: 2,
    bytes: 100,
    weight: 2,
  };
}

describe('createCleanseRepairExecutor（子代理修复执行器）', () => {
  it('以批上下文提示词派发子代理并回收成功结果', async () => {
    const dispatched: Array<{ prompt: string; workspaceRoot: string; threadId: string }> = [];
    const executor = createCleanseRepairExecutor({
      workspaceRoot: 'D:/proj',
      threadId: 'th1',
      dispatchSubagent: async (request) => {
        dispatched.push(request);
        return { ok: true, output: '已修复 2 处' };
      },
    });
    const outcome = await executor.run(makeBatch());
    expect(outcome.success).toBe(true);
    expect(outcome.batchIndex).toBe(2);
    expect(outcome.output).toContain('已修复');
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].workspaceRoot).toBe('D:/proj');
    // info 任务书含批内诊断定位与语言约束
    expect(dispatched[0].prompt).toContain('src/a.ts');
    expect(dispatched[0].prompt).toContain('TS2322');
    expect(dispatched[0].prompt).toContain('TypeScript');
    // info 修复闭环不自动提交：任务书必须显式禁止提交动作
    expect(dispatched[0].prompt).toContain('禁止');
    expect(dispatched[0].prompt).toContain('提交');
    expect(dispatched[0].prompt).toContain('行');
  });

  it('子代理派发失败回收为失败结算并带原因', async () => {
    const executor = createCleanseRepairExecutor({
      workspaceRoot: 'D:/proj',
      threadId: 'th1',
      dispatchSubagent: async () => ({ ok: false, error: '模型不可用' }),
    });
    const outcome = await executor.run(makeBatch());
    expect(outcome.success).toBe(false);
    expect(outcome.error).toContain('模型不可用');
    expect(outcome.batchIndex).toBe(2);
  });

  it('子代理抛异常回收为失败结算不外泄异常', async () => {
    const executor = createCleanseRepairExecutor({
      workspaceRoot: 'D:/proj',
      threadId: 'th1',
      dispatchSubagent: async () => {
        throw new Error('网络断开');
      },
    });
    const outcome = await executor.run(makeBatch());
    expect(outcome.success).toBe(false);
    expect(outcome.error).toContain('网络断开');
  });

  it('同文件迟到诊断经真实消息通道投递给原代理', async () => {
    const delivered: Array<{ taskId: string; count: number }> = [];
    let release: () => void = () => undefined;
    const settled = new Promise<void>((resolve) => {
      release = resolve;
    });
    const executor = createCleanseRepairExecutor({
      workspaceRoot: 'D:/proj',
      threadId: 'th1',
      dispatchSubagent: async (_request, hooks) => {
        hooks?.onTaskCreated?.('ta-7');
        await settled;
        return { ok: true, output: 'done', taskId: 'ta-7' };
      },
      sendFollowUp: async (taskId, diagnostics) => {
        delivered.push({ taskId, count: diagnostics.length });
        return true;
      },
    });
    const running = executor.run(makeBatch(), 1);
    // info 等任务创建回调登记后再投递迟到诊断
    await new Promise((resolve) => setTimeout(resolve, 0));
    const sent = await executor.followUp?.(1, [
      { checker: 'tsc', file: 'src/a.ts', line: 2, severity: 'error', message: '新增问题' },
    ]);
    expect(sent).toBe(true);
    expect(delivered).toEqual([{ taskId: 'ta-7', count: 1 }]);
    release();
    await running;
    // info 代理释放后寻址表清理：迟到诊断回退到重派
    await expect(executor.followUp?.(1, [])).resolves.toBe(false);
  });

  it('批结果经结果回调查询（快照查询入参）', async () => {
    let capturedTaskId = '';
    const executor = createCleanseRepairExecutor({
      workspaceRoot: 'D:/proj',
      threadId: 'th1',
      dispatchSubagent: async (request) => {
        capturedTaskId = request.prompt.slice(0, 10);
        return { ok: true, output: 'done', taskId: 'ta-9' };
      },
    });
    await executor.run(makeBatch());
    expect(capturedTaskId.length).toBeGreaterThan(0);
  });
});

describe('createCommandVerifyRunner（检查器命令验证执行器）', () => {
  const checkerDef = {
    id: 'jsts:tsc:.',
    label: 'tsc',
    language: 'TypeScript',
    root: '.',
    binary: 'tsc',
    binaries: ['tsc'],
    args: ['--noEmit'],
    verifyArgs: ['--noEmit', '--pretty', 'false'],
    parser: 'tsc' as const,
    command: 'tsc --noEmit',
  };

  it('执行检查器验证命令并解析诊断为统一结构', async () => {
    const runner = createCommandVerifyRunner({
      projectCwd: 'D:/proj',
      discovered: [checkerDef],
      runCommand: async (binary, args, cwd) => {
        expect(binary).toBe('tsc');
        expect(args).toEqual(['--noEmit', '--pretty', 'false']);
        expect(cwd.toLowerCase()).toContain('d:/proj'.replace(/\//g, path.sep).toLowerCase());
        return {
          stdout: 'src/a.ts(1,5): error TS2322: Type x is not assignable.',
          stderr: '',
          exitCode: 2,
        };
      },
    });
    const diagnostics = await runner.run({ checker: 'tsc', language: 'typescript' });
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      checker: 'tsc',
      file: 'src/a.ts',
      line: 1,
      column: 5,
      rule: 'TS2322',
      severity: 'error',
      language: 'typescript',
    });
  });

  it('检查器目录未命中时明确失败（不执行命令，不伪装成已清零）', async () => {
    let called = 0;
    const runner = createCommandVerifyRunner({
      projectCwd: 'D:/proj',
      discovered: [checkerDef],
      runCommand: async () => {
        called += 1;
        return { stdout: '', stderr: '', exitCode: 0 };
      },
    });
    // info cargo-clippy 不在已发现清单中：验证不可用必须上抛失败上下文
    await expect(runner.run({ checker: 'cargo-clippy', language: 'rust' })).rejects.toThrow('验证检查器不可用');
    expect(called).toBe(0);
  });

  it('命中清单按 checker 名匹配并执行命令解析', async () => {
    let called = 0;
    const runner = createCommandVerifyRunner({
      projectCwd: 'D:/proj',
      discovered: [checkerDef],
      runCommand: async () => {
        called += 1;
        return { stdout: '', stderr: '', exitCode: 0 };
      },
    });
    const diagnostics = await runner.run({ checker: 'tsc', language: 'typescript' });
    expect(called).toBe(1);
    expect(diagnostics).toHaveLength(0);
  });

  it('命令执行失败上抛失败原因（保留可诊断上下文）', async () => {
    const runner = createCommandVerifyRunner({
      projectCwd: 'D:/proj',
      discovered: [checkerDef],
      runCommand: async () => {
        throw new Error('spawn 失败');
      },
    });
    await expect(runner.run({ checker: 'tsc', language: 'typescript' })).rejects.toThrow('spawn 失败');
  });

});

/** Windows 命令脚本经 shell 启动判定 */
describe('requiresShellExecution', () => {
  it('win32 .cmd/.bat 需要 shell 启动', () => {
    expect(requiresShellExecution('D:\\nodejs\\tsc.cmd', 'win32')).toBe(true);
    expect(requiresShellExecution('C:\\bin\\run.bat', 'win32')).toBe(true);
  });

  it('win32 原生 exe 不需要 shell', () => {
    expect(requiresShellExecution('C:\\bin\\cargo.exe', 'win32')).toBe(false);
  });

  it('非 win32 始终不需要 shell', () => {
    expect(requiresShellExecution('/usr/bin/tsc', 'linux')).toBe(false);
  });
});
