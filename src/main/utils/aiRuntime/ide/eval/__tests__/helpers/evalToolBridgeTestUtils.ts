import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import type {
  EvalToolBridgeFailure,
  EvalToolBridgeResult,
  EvalToolBridgeSuccess,
  EvalToolHandler,
  EvalToolHandlerContext,
} from '../../evalToolBridgeTypes';

// 测试工作目录
export interface EvalToolBridgeWorkspace {
  // 目录路径
  root: string;
  // 清理目录
  cleanup: () => void;
}

// 创建隔离的测试目录
export function createEvalToolBridgeWorkspace(): EvalToolBridgeWorkspace {
  const root = mkdtempSync(join(tmpdir(), 'eval-tool-bridge-'));
  writeFileSync(join(root, 'note.txt'), 'hello-bridge', 'utf8');
  return {
    root,
    cleanup: () => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }),
  };
}

// 断言成功并返回结果
export function expectSuccess(result: EvalToolBridgeResult): EvalToolBridgeSuccess {
  if (!result.ok) {
    throw new Error(`预期成功，实际失败: ${result.code} ${result.error}`);
  }
  return result;
}

// 断言失败并返回结果
export function expectFailure(result: EvalToolBridgeResult): EvalToolBridgeFailure {
  if (result.ok) {
    throw new Error('预期失败，实际成功');
  }
  return result;
}

// 创建真实文件读取处理器
export function createReadHandler(root: string): EvalToolHandler {
  return (context: EvalToolHandlerContext): string => {
    if (!context.path) {
      throw new Error('缺少读取路径');
    }
    return readFileSync(resolve(root, context.path), 'utf8');
  };
}

// 创建真实文件写入处理器
export function createWriteHandler(root: string): EvalToolHandler {
  return (context: EvalToolHandlerContext): string => {
    if (!context.path) {
      throw new Error('缺少写入路径');
    }
    writeFileSync(resolve(root, context.path), String(context.args.content ?? ''), 'utf8');
    return 'written';
  };
}

// 创建带调用计数的处理器
export function createCountingHandler(counter: { calls: number }): EvalToolHandler {
  return () => {
    counter.calls += 1;
    return 'ok';
  };
}
