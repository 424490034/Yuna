/**
 * 外部会话工具翻译核心
 *
 * 口径：
 * - 把外来工具名/参数/结果包络翻译为本地同名工具，使导入转录原生渲染并可直接续跑；
 * - 无对应本地工具时保留外来工具名、原始入参与结果；
 * - 结果只翻译纯文本包络（退出码/输出头），结构化详情缺失时保持原样。
 */

import type { MessageContentBlock } from './sessionMessageBlocksCore';
import type { SessionEntry } from './sessionEntriesCore';
import type { ForeignSessionSource } from './foreignSessionTypes';
import { isForeignRecord } from './foreignSessionRecordCore';
import { resolveNativeCall } from './foreignSessionToolSourceCore';
import { asArgs, type CallRecord } from './foreignSessionToolSharedCore';

/** Claude 失败命令的退出码头 */
const CLAUDE_EXIT = /^Exit code -?\d+(?:\n|$)/;

/** Antigravity 结果以退出码行开头 */
const AGY_EXIT = /^Command exited with code -?\d+\.(?:\n\n(?:Command output:\n|No output from the command\.))?/;

/** Codex 结果头部闭合到 `Output:` 行 */
function codexOutput(text: string): string | undefined {
  if (text.startsWith('Output:')) {
    return text.length > 'Output:'.length ? text.slice('Output:'.length).replace(/^\n/, '') : undefined;
  }
  if (text.startsWith('{')) {
    return undefined;
  }
  const marker = '\nOutput:';
  const at = text.indexOf(marker);
  return at < 0 ? undefined : text.slice(at + marker.length).replace(/^\n/, '');
}

/** 按来源剥离 shell 结果包络 */
function stripShellEnvelope(source: ForeignSessionSource, value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  if (source === 'claude') {
    return value.replace(CLAUDE_EXIT, '');
  }
  if (source === 'codex') {
    return codexOutput(value) ?? value;
  }
  const match = AGY_EXIT.exec(value);
  return match ? value.slice(match[0].length) : value;
}

/** 读取调用入参：对象直读，JSON 字符串解码（Codex 参数常以字符串保存） */
function callArgs(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'string') {
    return asArgs(value);
  }
  try {
    const parsed: unknown = JSON.parse(value);
    return isForeignRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** 翻译单个块并记录调用映射 */
function translateBlock(
  source: ForeignSessionSource,
  block: MessageContentBlock,
  calls: Map<string, CallRecord>,
): MessageContentBlock {
  if (block.type === 'tool-call') {
    const native = resolveNativeCall(source, block.toolName, callArgs(block.input) ?? {});
    if (!native) {
      calls.set(block.toolCallId, { name: block.toolName, shell: false });
      return block;
    }
    calls.set(block.toolCallId, { name: native.name, shell: native.name === 'bash' });
    return { ...block, toolName: native.name, input: native.input };
  }
  if (block.type === 'tool-result') {
    const call = calls.get(block.toolCallId);
    if (!call) {
      return block;
    }
    return {
      ...block,
      toolName: call.name,
      ...(call.shell ? { output: stripShellEnvelope(source, block.output) } : {}),
    };
  }
  return block;
}

/**
 * 把导入条目中的工具调用与结果翻译为本地工具
 *
 * @param source 外部会话来源
 * @param entries 已解析的本地条目
 * @returns 工具名/参数/结果已翻译的新条目序列
 */
export function translateForeignSessionTools(
  source: ForeignSessionSource,
  entries: readonly SessionEntry[],
): SessionEntry[] {
  const calls = new Map<string, CallRecord>();
  return entries.map((entry) => {
    if (entry.kind !== 'message' || !entry.blocks) {
      return entry;
    }
    return { ...entry, blocks: entry.blocks.map((block) => translateBlock(source, block, calls)) };
  });
}
