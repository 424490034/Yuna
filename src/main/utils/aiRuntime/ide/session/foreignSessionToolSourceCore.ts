/**
 * 外部会话工具名/参数翻译
 *
 * 口径：
 * - 按来源把外来工具名及其参数翻译为本地同名工具；
 * - 参数缺失或形状不符时返回 undefined，保留外来调用原样；
 * - 计划统一翻译为本地 todo 全量替换列表。
 */

import type { ForeignSessionSource } from './foreignSessionTypes';
import {
  bashCall,
  editCall,
  globCall,
  grepCall,
  isMcpName,
  positiveInt,
  readCall,
  readTarget,
  replacement,
  replacements,
  scopedPath,
  shellCommand,
  str,
  strings,
  todoCall,
  type NativeToolCall,
} from './foreignSessionToolSharedCore';

/** Claude 工具名/参数翻译 */
function resolveClaudeCall(name: string, args: Record<string, unknown>): NativeToolCall | undefined {
  if (isMcpName(name)) {
    return { name, input: args };
  }
  if (name === 'Bash') {
    const command = str(args, 'command');
    return command ? bashCall(command) : undefined;
  }
  if (name === 'Read') {
    const file = str(args, 'file_path');
    if (!file) {
      return undefined;
    }
    const offset = positiveInt(args, 'offset');
    const limit = positiveInt(args, 'limit');
    return readCall(readTarget(file, offset, limit && (offset ?? 1) + limit - 1));
  }
  if (name === 'Write') {
    const file = str(args, 'file_path');
    return file && typeof args.content === 'string'
      ? { name: 'write', input: { path: file, content: args.content } }
      : undefined;
  }
  if (name === 'Edit') {
    const file = str(args, 'file_path');
    const edit = replacement(args, 'old_string', 'new_string');
    return file && edit ? editCall(file, [edit]) : undefined;
  }
  if (name === 'MultiEdit') {
    const file = str(args, 'file_path');
    return file ? editCall(file, replacements(args.edits, 'old_string', 'new_string')) : undefined;
  }
  if (name === 'Grep') {
    return grepCall(str(args, 'pattern'), scopedPath(str(args, 'path'), str(args, 'glob')), args['-i'] === true);
  }
  if (name === 'Glob') {
    return globCall(str(args, 'path'), str(args, 'pattern'));
  }
  if (name === 'LS') {
    const dir = str(args, 'path');
    return dir ? readCall(dir) : undefined;
  }
  if (name === 'WebFetch') {
    const url = str(args, 'url');
    return url ? readCall(url) : undefined;
  }
  if (name === 'WebSearch') {
    return webSearchCall(str(args, 'query'), strings(args.allowed_domains), strings(args.blocked_domains));
  }
  if (name === 'TodoWrite') {
    return todoCall(args.todos, 'content', 'status');
  }
  if (name === 'Task' || name === 'Agent') {
    const task = str(args, 'prompt');
    return task ? { name: 'task', input: { agent: str(args, 'subagent_type') ?? 'task', task } } : undefined;
  }
  return undefined;
}

/** 网页搜索调用：域名过滤转为 site: 运算符 */
function webSearchCall(query: string | undefined, allowed: string[], blocked: string[]): NativeToolCall | undefined {
  if (!query) {
    return undefined;
  }
  const filters = [...allowed.map((domain) => `site:${domain}`), ...blocked.map((domain) => `-site:${domain}`)];
  return { name: 'web_search', input: { query: [query, filters.join(' ')].filter(Boolean).join(' ') } };
}

/** Codex 工具名/参数翻译 */
function resolveCodexCall(name: string, args: Record<string, unknown>): NativeToolCall | undefined {
  const slash = name.indexOf('/');
  if (slash > 0) {
    return { name: `mcp__${name.slice(0, slash)}__${name.slice(slash + 1)}`, input: args };
  }
  if (name === 'shell' || name === 'shell_command' || name === 'local_shell' || name === 'exec_command') {
    const command = shellCommand(args.command ?? args.cmd);
    const cwd = str(args, 'workdir') ?? str(args, 'working_directory');
    return command ? bashCall(command, cwd) : undefined;
  }
  if (name === 'apply_patch') {
    const input = str(args, 'input');
    return input ? { name: 'edit', input: { input } } : undefined;
  }
  if (name === 'exec') {
    const code = str(args, 'input');
    return code ? { name: 'eval', input: { language: 'js', code } } : undefined;
  }
  if (name === 'update_plan') {
    return todoCall(args.plan, 'step', 'status');
  }
  if (name === 'view_image') {
    const file = str(args, 'path');
    return file ? readCall(file) : undefined;
  }
  if (name === 'read_file') {
    const file = str(args, 'file_path');
    if (!file) {
      return undefined;
    }
    const offset = positiveInt(args, 'offset');
    const limit = positiveInt(args, 'limit');
    return readCall(readTarget(file, offset, limit && (offset ?? 1) + limit - 1));
  }
  if (name === 'list_dir') {
    const dir = str(args, 'dir_path');
    return dir ? readCall(dir) : undefined;
  }
  if (name === 'grep_files') {
    return grepCall(str(args, 'pattern'), scopedPath(str(args, 'path'), str(args, 'include')), false);
  }
  if (name === 'web_search') {
    const type = str(args, 'type');
    const url = str(args, 'url');
    if (type === 'open_page' && url) {
      return readCall(url);
    }
    const query = str(args, 'query') ?? strings(args.queries)[0];
    return query ? { name: 'web_search', input: { query } } : undefined;
  }
  return undefined;
}

/** Antigravity 工具名/参数翻译 */
function resolveAgyCall(name: string, args: Record<string, unknown>): NativeToolCall | undefined {
  if (name === 'run_command') {
    const command = str(args, 'CommandLine');
    return command ? bashCall(command, str(args, 'Cwd')) : undefined;
  }
  if (name === 'read_file') {
    const file = str(args, 'Path');
    return file ? readCall(readTarget(file, positiveInt(args, 'StartLine'), positiveInt(args, 'EndLine'))) : undefined;
  }
  if (name === 'edit_file') {
    const file = str(args, 'Path');
    if (!file) {
      return undefined;
    }
    const single = replacement(args, 'Target', 'Replacement');
    return single ? editCall(file, [single]) : editCall(file, replacements(args.Edits, 'Target', 'Replacement'));
  }
  if (name === 'write_file') {
    const file = str(args, 'Path');
    return file && typeof args.Content === 'string'
      ? { name: 'write', input: { path: file, content: args.Content } }
      : undefined;
  }
  if (name === 'search_web') {
    const query = str(args, 'query');
    const domain = str(args, 'domain');
    return query ? { name: 'web_search', input: { query: domain ? `${query} site:${domain}` : query } } : undefined;
  }
  if (name === 'update_steps') {
    return todoCall(args.steps, 'title', 'status');
  }
  if (name === 'invoke_subagent') {
    const task = str(args, 'Prompt');
    return task ? { name: 'task', input: { agent: 'task', task } } : undefined;
  }
  return undefined;
}

/**
 * 按来源解析外来工具调用
 *
 * @param source 外部会话来源
 * @param name 外来工具名
 * @param args 外来工具入参
 * @returns 本地工具调用；无对应工具时 undefined
 */
export function resolveNativeCall(
  source: ForeignSessionSource,
  name: string,
  args: Record<string, unknown>,
): NativeToolCall | undefined {
  if (source === 'claude') {
    return resolveClaudeCall(name, args);
  }
  return source === 'codex' ? resolveCodexCall(name, args) : resolveAgyCall(name, args);
}
