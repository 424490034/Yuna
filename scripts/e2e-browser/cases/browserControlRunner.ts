// info 原生浏览器 E2E 用例：经 IDE 对话 RPC 驱动 Edge 窗口 browser_control，断言工具结果与页面副作用
import * as fs from 'fs';
import {
  registerCaseScript,
  resetMockAndState,
  getMockCursor,
  type MockStep,
} from '../harness/fixtureServer';
import { ideRpc } from '../harness/client';
import type { AppDriver } from '../harness/driver';

// info 用例执行上下文
export interface BrowserCaseCtx {
  servePort: number;
  driver: AppDriver;
  threadId: string;
  yunaWinId: string;
  fixBase: string;
  artifactsDir: string;
}

// info IDE 线程消息最小形状
interface IdeMessage {
  role?: string;
  content?: unknown;
}

// info 用例结果
export interface BrowserCaseResult {
  id: string;
  name: string;
  status: 'PASS' | 'FAIL';
  durationMs: number;
  failures: string[];
  evidence: string;
  cursor: number;
}

// info 断言收集器
export class Checks {
  failures: string[] = [];

  // info 断言为真
  add(ok: boolean, message: string): void {
    if (!ok) this.failures.push(message);
  }

  // info 文本包含关键词
  includes(text: string, needle: string, message: string): void {
    this.add(text.includes(needle), `${message}（未包含 ${needle}）`);
  }
}

// info 从消息抽取工具调用名与工具结果文本
function extractToolEvidence(messages: IdeMessage[]): {
  calls: string[];
  resultText: string;
} {
  const calls: string[] = [];
  const resultParts: string[] = [];
  for (const message of messages) {
    const raw =
      typeof message.content === 'string'
        ? message.content
        : JSON.stringify(message.content ?? '');
    if (message.role === 'tool') {
      resultParts.push(raw);
      continue;
    }
    if (message.role !== 'assistant') continue;
    try {
      const parsed = JSON.parse(raw) as {
        parts?: Array<{ type?: string; name?: string; result?: string }>;
      };
      for (const part of parsed.parts ?? []) {
        if (part.type !== 'tool') continue;
        if (typeof part.name === 'string') calls.push(part.name);
        if (typeof part.result === 'string') resultParts.push(part.result);
      }
    } catch {
      for (const match of raw.matchAll(
        /<tool_call\s+tool="([^"]+)"[\s\S]*?<tool_result[^>]*>([\s\S]*?)<\/tool_result>/g,
      )) {
        calls.push(match[1]);
        resultParts.push(match[2]);
      }
    }
  }
  return { calls, resultText: resultParts.join('\n') };
}

// info 读取消息文本（结构化 parts 兼容）
function messageText(message: IdeMessage): string {
  return typeof message.content === 'string'
    ? message.content
    : JSON.stringify(message.content ?? '');
}

// info 发送一轮对话并等待 Mock 最终标记落库
async function sendAndWait(
  ctx: BrowserCaseCtx,
  caseId: string,
  message: string,
  marker: string,
): Promise<IdeMessage[]> {
  const before = await ideRpc<{ messages: IdeMessage[] }>(
    ctx.servePort,
    'threads:messages',
    [ctx.threadId],
    ctx.yunaWinId,
  );
  const baseline = before.messages?.length ?? 0;
  let lastSignature = '';
  let quietCount = 0;
  const deadline = Date.now() + 120000;
  let sent = false;
  while (Date.now() < deadline) {
    if (!sent) {
      try {
        await ideRpc(
          ctx.servePort,
          'chat:send',
          [
            {
              threadId: ctx.threadId,
              text: `[E2E:${caseId}] ${message}`,
              modelId: 'e2e-mock',
            },
          ],
          ctx.yunaWinId,
        );
        sent = true;
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        if (!text.includes('chat-in-flight')) throw error;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }
    }
    const detail = await ideRpc<{ messages: IdeMessage[] }>(
      ctx.servePort,
      'threads:messages',
      [ctx.threadId],
      ctx.yunaWinId,
    );
    const light = await ideRpc<{
      threads: Array<{ id: string; isAwaitingReply?: boolean }>;
    }>(ctx.servePort, 'threads:listLight', [], ctx.yunaWinId);
    const messages = detail.messages ?? [];
    const row = (light.threads ?? []).find((item) => item.id === ctx.threadId);
    const last = messages[messages.length - 1];
    const finished =
      row?.isAwaitingReply !== true &&
      messages.length > baseline &&
      last?.role === 'assistant' &&
      messageText(last).includes(marker);
    const signature = `${messages.length}:${messageText(last).length}`;
    if (finished && signature === lastSignature) {
      quietCount += 1;
      if (quietCount >= 2) return messages;
    } else {
      quietCount = 0;
      lastSignature = signature;
    }
    await new Promise((resolve) => setTimeout(resolve, 800));
  }
  throw new Error(`用例 ${caseId} 等待终态超时`);
}

// info 执行单条用例：脚本注册 → 对话 → 断言
export async function runCase(
  ctx: BrowserCaseCtx,
  input: {
    id: string;
    name: string;
    message: string;
    steps: MockStep[];
    marker: string;
    assert: (
      checks: Checks,
      evidence: { calls: string[]; resultText: string },
      ctx: BrowserCaseCtx,
    ) => Promise<void>;
  },
): Promise<BrowserCaseResult> {
  const startedAt = Date.now();
  const checks = new Checks();
  let messages: IdeMessage[] = [];
  try {
    resetMockAndState();
    registerCaseScript(input.id, input.steps);
    messages = await sendAndWait(ctx, input.id, input.message, input.marker);
    const evidence = extractToolEvidence(messages);
    checks.add(
      evidence.calls.includes('write'),
      '真实调用 write xd://browser_control',
    );
    await input.assert(checks, evidence, ctx);
  } catch (error) {
    checks.failures.push(
      error instanceof Error ? error.message : String(error),
    );
  }
  return {
    id: input.id,
    name: input.name,
    status: checks.failures.length === 0 ? 'PASS' : 'FAIL',
    durationMs: Date.now() - startedAt,
    failures: checks.failures,
    evidence: messages
      .map((item) => messageText(item))
      .join('\n')
      .slice(-6000),
    cursor: getMockCursor(input.id),
  };
}

// info 从截图结果提取落盘路径
export function extractPngPath(resultText: string): string | null {
  const match = /([A-Za-z]:[\\/][^"\r\n]+\.png)/.exec(resultText);
  return match ? match[1].replace(/\\\\/g, '\\') : null;
}

// info 构造 browser_control 设备调用（discoverable 工具经 write xd://browser_control 执行）
export function browserCall(args: Record<string, unknown>): {
  name: string;
  args: Record<string, unknown>;
} {
  return {
    name: 'write',
    args: { path: 'xd://browser_control', content: JSON.stringify(args) },
  };
}
