/**
 * OpenSSH 客户端配置加载器。
 *
 * 口径：
 * - 用户配置 `~/.ssh/config` 与系统配置按顺序读取；相对 Include 以各自根目录为基准；
 * - Include 支持 `*`/`?` 通配与 `~/` 展开，嵌套上限 16 层；
 * - Include 指向的文件不可读时只记录告警，不中断整体解析。
 */
import { globSync, readFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  applySshConfigDirective,
  createEmptySshConfigDirectives,
  resolveSshHostConfig,
  splitSshConfigArgs,
  stripSshConfigComment,
  type SshConfig,
  type SshConfigBlock,
  type SshConfigBlockKind,
  type SshConfigDirectives,
} from './sshConfigCore';

/** Include 嵌套上限 */
const MAX_INCLUDE_DEPTH = 16;

/** 通配字符 */
const GLOB_CHARS = /[*?[]/;

/** 指令行：Keyword args、Keyword=args、Keyword = args */
const DIRECTIVE_RE = /^\s*([A-Za-z][A-Za-z0-9]*)\s*(?:=\s*)?(.*?)\s*$/;

/** 加载选项 */
export interface SshConfigLoadOptions {
  /** 用户主目录 */
  home: string;
  /** 系统配置路径（缺省按平台推断） */
  systemConfigPath?: string;
  /** 是否读取系统配置（缺省读取） */
  includeSystem?: boolean;
  /** 读取文本文件（测试注入） */
  readFile?: (absPath: string) => string | null;
  /** 展开通配路径（测试注入） */
  expandGlob?: (absPattern: string) => string[];
}

/** 扫描状态（同一根配置的 Include 共享） */
interface ScanState {
  blocks: SshConfigBlock[];
  current: SshConfigBlock | null;
  warnings: string[];
  visited: Set<string>;
  home: string;
  readFile: (absPath: string) => string | null;
  expandGlob: (absPattern: string) => string[];
}

/** 默认读取文件：不可读返回 null */
function defaultReadFile(absPath: string): string | null {
  try {
    return readFileSync(absPath, 'utf8');
  } catch {
    return null;
  }
}

/** 默认通配展开：无匹配返回空数组 */
function defaultExpandGlob(absPattern: string): string[] {
  try {
    return globSync(absPattern).slice().sort();
  } catch {
    return [];
  }
}

/** 展开 `~` 与 `~/` 前缀 */
function expandTilde(value: string, home: string): string {
  if (value === '~') return home;
  if (value.startsWith('~/') || value.startsWith('~\\')) return path.join(home, value.slice(2));
  return value;
}

/** 计算 Include 参数指向的文件列表 */
function resolveIncludeTargets(state: ScanState, baseDir: string, arg: string): string[] {
  const expanded = expandTilde(arg, state.home);
  const absolute = path.isAbsolute(expanded) ? expanded : path.resolve(baseDir, expanded);
  if (!GLOB_CHARS.test(absolute)) return [absolute];
  return state.expandGlob(absolute);
}

/** 新建配置块 */
function createBlock(kind: SshConfigBlockKind, patterns: string[], source: string, line: number): SshConfigBlock {
  return { kind, patterns, directives: createEmptySshConfigDirectives(), source, line };
}

/** 读取并扫描单个配置文件（Include 递归入口） */
function scanFile(state: ScanState, file: string, baseDir: string, depth: number, required: boolean): void {
  const absolute = path.resolve(file);
  if (state.visited.has(absolute)) return;
  state.visited.add(absolute);
  const content = state.readFile(absolute);
  if (content === null) {
    if (required) state.warnings.push(`SSH 配置 Include 不可读：${absolute}`);
    return;
  }
  scanText(state, content, absolute, baseDir, depth);
}

/** 扫描配置文本，按文件顺序累积配置块 */
function scanText(state: ScanState, text: string, source: string, baseDir: string, depth: number): void {
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = parseSshConfigLine(stripLine(lines[index]));
    if (!line) continue;
    const { keyword, args } = line;
    if (keyword === 'host' || keyword === 'match') {
      state.current = createBlock(keyword === 'host' ? 'host' : 'match', args, source, index + 1);
      state.blocks.push(state.current);
      continue;
    }
    if (keyword === 'include') {
      if (depth >= MAX_INCLUDE_DEPTH) {
        state.warnings.push(`${source}:${index + 1} Include 嵌套超过 ${MAX_INCLUDE_DEPTH} 层`);
        continue;
      }
      for (const arg of args) {
        for (const target of resolveIncludeTargets(state, baseDir, arg)) {
          scanFile(state, target, baseDir, depth + 1, true);
        }
      }
      continue;
    }
    if (!state.current) {
      state.current = createBlock('global', [], source, index + 1);
      state.blocks.push(state.current);
    }
    applySshConfigDirective(state.current, keyword, args, state.warnings);
  }
}

/** 去注释并裁剪空白 */
function stripLine(line: string): string {
  return stripSshConfigComment(line).trim();
}

/**
 * 解析单条指令行。
 * @param line 去注释后的非空行
 * @returns 关键字与参数；非指令返回 null
 */
function parseSshConfigLine(line: string): { keyword: string; args: string[] } | null {
  const matched = DIRECTIVE_RE.exec(line);
  if (!matched) return null;
  return { keyword: matched[1].toLowerCase(), args: splitSshConfigArgs(matched[2] ?? '') };
}

/**
 * 解析单文件配置文本（不展开 Include）。
 * @param text 配置文本
 * @param source 来源标识
 * @returns 解析结果
 */
export function parseSshConfigText(text: string, source = '<inline>'): SshConfig {
  const state: ScanState = {
    blocks: [],
    current: null,
    warnings: [],
    visited: new Set<string>(),
    home: '',
    readFile: () => null,
    expandGlob: () => [],
  };
  scanText(state, text, source, '', 0);
  return { blocks: state.blocks, warnings: state.warnings };
}

/**
 * 读取用户与系统 SSH 配置（含 Include）。
 * @param options 加载选项
 * @returns 解析结果
 */
export function loadSshConfig(options: SshConfigLoadOptions): SshConfig {
  const state: ScanState = {
    blocks: [],
    current: null,
    warnings: [],
    visited: new Set<string>(),
    home: options.home,
    readFile: options.readFile ?? defaultReadFile,
    expandGlob: options.expandGlob ?? defaultExpandGlob,
  };
  const userDir = path.join(options.home, '.ssh');
  scanFile(state, path.join(userDir, 'config'), userDir, 0, false);
  if (options.includeSystem !== false) {
    const systemPath = options.systemConfigPath ?? defaultSystemConfigPath();
    if (systemPath) {
      state.current = null;
      scanFile(state, systemPath, path.dirname(systemPath), 0, false);
    }
  }
  return { blocks: state.blocks, warnings: state.warnings };
}

/** 系统配置默认路径 */
function defaultSystemConfigPath(): string {
	return process.platform === 'win32' ? 'C:\\ProgramData\\ssh\\ssh_config' : '/etc/ssh/ssh_config';
}

/**
 * 解析目标主机在当前用户 ssh_config 中的生效指令。
 * @param host 主机或别名
 * @param home 用户主目录
 * @returns 生效指令；读取或解析失败返回 undefined
 */
export function resolveSshHostDirectives(host: string, home = os.homedir()): SshConfigDirectives | undefined {
	const target = host.trim();
	if (!target) {
		return undefined;
	}
	try {
		return resolveSshHostConfig(loadSshConfig({ home }), target);
	} catch {
		return undefined;
	}
}
