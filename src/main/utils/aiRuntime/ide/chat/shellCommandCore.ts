/**
 * shellCommandCore — agent 命令执行纯核心（洋葱圈 Core 层）
 * Bash 等价工具规格：超时钳制（默认 120s / 上限 600s）、
 * 文件副作用命令阻断（重定向/tee/sed -i/文件系统写命令，强制走 write_file/edit_file 审阅路径）、
 * 输出封顶（保留尾部）、Windows POSIX shell 探测（Git Bash/MSYS/Cygwin）。
 */

import { spawnSync } from 'node:child_process';
import * as nodeFs from 'node:fs';
import * as nodePath from 'node:path';

import { buildTruncateMeta, formatTruncateNotice } from './toolOutputMetaCore';

/** 默认超时（毫秒） */
export const COMMAND_DEFAULT_TIMEOUT_MS = 120_000;

/** 超时上限（毫秒） */
export const COMMAND_MAX_TIMEOUT_MS = 600_000;

/** 输出封顶（字符；stdout/stderr 合计） */
export const COMMAND_MAX_OUTPUT_CHARS = 100_000;

/** 输出累积缓冲上限（字节；超出丢头部，保尾部） */
export const COMMAND_MAX_BUFFER_BYTES = 5 * 1024 * 1024;

/**
 * 命令副作用守卫（禁文件写入类命令，写入必须走 write_file/edit_file 审阅路径）
 * 检测语义：
 * - 引号内内容掩码为空白（引号内 > 不算重定向），引号字符本身保留
 * - 重定向捕获 fd 前缀全形态（2> / 1>> / 2>| / &>），/dev/null、nul、/dev/fd/N、&N、
 *   fd 数字等无副作用目标放行（npm test >/dev/null 2>&1 类常见命令不再误拦；
 *   旧正则 (^|[\s;|&])>{1,2} 对 2>err.txt 绕过）
 * @returns 通过返回 null；违规返回原因
 */
export function checkCommandSideEffects(command: string): string | null {
  const trimmed = command.trim();
  if (!trimmed) {
    return '命令为空';
  }
  const inspected = maskShellQuotedText(command);
  // info 重定向检测：fd 前缀全形态 + 放行无副作用目标（fileRedirect 正则）；
  // info (?=\S) 锚定 target 首字符——防止 \s* 回溯到空白处使放行目标失效（> /dev/null 带空格场景）
  const allowedRedirectTarget = String.raw`(?:&?\d\b|/dev/null\b|/dev/fd/\d+\b|nul\b)`;
  const fileRedirect = new RegExp(
    String.raw`(?:^|[^&])(?:\d*>>?|\d*>\||&>)\s*(?=\S)(?!${allowedRedirectTarget})`,
    'i',
  );
  if (fileRedirect.test(inspected)) {
    return '命令包含文件重定向/tee；文件写入请改用 write_file 或 edit_file（支持审阅与回滚）';
  }
  // info tee 写文件操作数级校验：每个 tee 调用的全部操作数（剥除 -x 选项与重定向 token）
  // info 均须属无副作用目标（-、/dev/null、nul）才放行——旧正则只看首个操作数，
  // info `tee /dev/null out.txt` 形态绕过写入拦截
  if (teeWritesFile(inspected)) {
    return '命令包含 tee 写文件；文件写入请改用 write_file 或 edit_file（支持审阅与回滚）';
  }
  // info sed -i 就地改写
  if (/(?:^|[;&|()]\s*)sed\b[^;&|]*\s-i(?:\s|$)/i.test(inspected)) {
    return '禁止 sed -i 就地改写文件；请改用 edit_file（支持审阅与回滚）';
  }
  // info perl 就地改写（-i / -pi）
  if (/(?:^|[;&|()]\s*)perl\b[^;&|]*\s-(?:i|pi)(?:\s|$)/i.test(inspected)) {
    return '禁止 perl -i 就地改写文件；请改用 edit_file（支持审阅与回滚）';
  }
  // info 文件系统写命令（创建/移动/复制/删除，绕过审阅路径）
  if (/(?:^|[;&|()]\s*)(?:rm|rmdir|mv|cp|touch|mkdir)\b/i.test(inspected)) {
    return '命令包含文件系统写操作（rm/mv/cp/touch/mkdir）；请改用 write_file/edit_file 管理文件（支持审阅与回滚）';
  }
  // info PowerShell 文件写入 cmdlet（Windows shell 场景）
  if (/\b(?:Set-Content|Add-Content|Out-File|Remove-Item|New-Item)\b/i.test(inspected)) {
    return '命令包含 PowerShell 文件写入操作；请改用 write_file/edit_file（支持审阅与回滚）';
  }
  return null;
}

/**
 * tee 写文件操作数级判定：定位每个 tee 调用，剥除 -x 选项与重定向 token（后者由
 * fileRedirect 规则单独校验）后，全部操作数须属无副作用目标（-、/dev/null、nul）才放行。
 * 裸 tee（无操作数，纯管道回显）放行。
 */
function teeWritesFile(inspected: string): boolean {
  const teeRe = /(?:^|[;&|()]\s*)tee(?:\s+-[a-zA-Z]+)*/gi;
  let m: RegExpExecArray | null;
  while ((m = teeRe.exec(inspected)) !== null) {
    // info 参数段：tee 之后到下一个管道/分隔符/行尾
    const segment = inspected.slice(m.index + m[0].length).split(/[;&|]/)[0];
    const operands = segment.trim().split(/\s+/).filter(Boolean);
    for (const token of operands) {
      if (/^>>?/.test(token)) {
        continue;
      }
      const t = token.toLowerCase();
      if (t === '-' || t === '/dev/null' || t === 'nul') {
        continue;
      }
      return true;
    }
  }
  return false;
}

/** 子代理命令禁读目录特征（其他 agent 会话、用户数据与凭据目录） */
const SUBAGENT_RESTRICTED_PATH_PATTERNS: ReadonlyArray<RegExp> = [
  /(?:^|[\\/\s"'=])\.kimi(?:[\\/]|$)/i,
  /(?:^|[\\/\s"'=])\.omp(?:[\\/]|$)/i,
  /(?:^|[\\/\s"'=])\.claude(?:[\\/]|$)/i,
  /(?:^|[\\/\s"'=])\.codex(?:[\\/]|$)/i,
  /(?:^|[\\/\s"'=])\.gemini(?:[\\/]|$)/i,
  /(?:^|[\\/\s"'=])\.cursor(?:[\\/]|$)/i,
  /(?:^|[\\/\s"'=])\.continue(?:[\\/]|$)/i,
  /(?:^|[\\/\s"'=])\.aider(?:[\\/]|$)/i,
  /(?:^|[\\/\s"'=])\.ssh(?:[\\/]|$)/i,
  /(?:^|[\\/\s"'=])\.aws(?:[\\/]|$)/i,
  /(?:^|[\\/\s"'=])\.gnupg(?:[\\/]|$)/i,
  /appdata[\\/]+(?:local[\\/]+temp[\\/]+opencode|roaming[\\/]+opencode)/i,
  /node_modules[\\/]+\.cache[\\/]+yuna-/i,
];

/**
 * 子代理命令边界守卫：禁止读取其他 agent 会话、用户数据与凭据目录。
 * 仅对子代理生效；主会话保持原有工作区/参考根语义。
 * @param command 原始命令文本
 * @returns 命中返回拒绝原因；未命中返回 null
 */
export function checkSubagentCommandBoundary(command: string): string | null {
  for (const pattern of SUBAGENT_RESTRICTED_PATH_PATTERNS) {
    if (pattern.test(command)) {
      return '子代理命令不得访问其他 agent 会话、用户数据或凭据目录；请在当前工作区内完成操作。';
    }
  }
  return null;
}

/**
 * 引号内内容掩码为空白：
 * 引号字符本身保留、引号内内容替换为空格、反斜杠转义按 shell 规则处理——
 * 保证 `> "out.txt"`（掩码后 `\S+` 命中引号字符）仍被拦截
 */
export function maskShellQuotedText(command: string): string {
  let out = '';
  let quote: '"' | "'" | null = null;
  let escaped = false;
  for (const ch of command) {
    if (escaped) {
      out += ' ';
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      out += quote ? ' ' : ch;
      escaped = quote !== "'";
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
        out += ch;
      } else {
        out += ' ';
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      continue;
    }
    out += ch;
  }
  return out;
}

/** 钳制超时到合法区间（下限 500ms，防 timeoutMs=1 误杀正常命令） */
export function clampCommandTimeout(timeoutMs?: number): number {
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return COMMAND_DEFAULT_TIMEOUT_MS;
  }
  return Math.max(500, Math.min(Math.floor(timeoutMs), COMMAND_MAX_TIMEOUT_MS));
}

/**
 * 截断命令输出（保留尾部 + 截断提示；环形缓冲语义——
 * 构建/测试的报错信息通常位于输出尾部）
 */
export function truncateCommandOutput(output: string): string {
  if (output.length <= COMMAND_MAX_OUTPUT_CHARS) {
    return output;
  }
  const omitted = output.length - COMMAND_MAX_OUTPUT_CHARS;
  const kept = output.slice(-COMMAND_MAX_OUTPUT_CHARS);
  // info 统一截断元数据提示（B2）：尾注含方向/行号区间/字符占比的结构化格式
  const notice = formatTruncateNotice(
    buildTruncateMeta({ original: output, kept, direction: 'tail' }),
  );
  return `...(head ${omitted} characters omitted)\n${kept}\n${notice}`;
}

/**
 * 环形缓冲式追加（Buffer 分片数组；总长超上限时丢头部，保尾部）
 */
export class TailBuffer {
  private chunks: Buffer[] = [];
  private total = 0;

  /** 追加字节块（超出上限丢头部） */
  append(chunk: Buffer): void {
    this.chunks.push(chunk);
    this.total += chunk.length;
    while (this.total > COMMAND_MAX_BUFFER_BYTES && this.chunks.length > 1) {
      const dropped = this.chunks.shift();
      this.total -= dropped?.length ?? 0;
    }
  }

  /** 合并全部字节（用于最终解码） */
  toBuffer(): Buffer {
    return Buffer.concat(this.chunks);
  }
}

/** Windows POSIX shell 探测缓存（进程级一次） */
let cachedWindowsPosixShell: string | null | undefined;

/**
 * 探测 Windows 下可用的 POSIX shell（Git Bash/MSYS/Cygwin）
 * 探测顺序：env YUNA_BASH_PATH → Git for Windows 常见安装路径 → PATH 中的 bash.exe
 * @returns bash.exe 绝对路径；未探测到返回 null（回退 cmd）
 */
export function detectWindowsPosixShell(): string | null {
  if (cachedWindowsPosixShell !== undefined) {
    return cachedWindowsPosixShell;
  }
  cachedWindowsPosixShell = detectWindowsPosixShellUncached();
  return cachedWindowsPosixShell;
}

/** bash 可执行性探针标记（实际执行验证而非仅存在性探测） */
const BASH_PROBE_MARKER = '__ide_bash_ok__';
/** bash 探针超时（ms；损坏的 bash.exe 挂起时快速失败） */
const BASH_PROBE_TIMEOUT_MS = 4000;

/**
 * bash 运行时探针：执行 `bash -c printf 标记` 验证可正常产出
 * （仅 existsSync 无法识别损坏的 bash.exe；System32 的 WSL launcher 靠路径剔除）
 */
function probeBashExecutable(bashPath: string): boolean {
  try {
    const res = spawnSync(bashPath, ['-c', `printf ${BASH_PROBE_MARKER}`], {
      timeout: BASH_PROBE_TIMEOUT_MS,
      windowsHide: true,
      encoding: 'utf-8',
    });
    return res.status === 0 && (res.stdout ?? '').includes(BASH_PROBE_MARKER);
  } catch {
    return false;
  }
}

/** 未缓存探测实现 */
function detectWindowsPosixShellUncached(): string | null {
  // info Git for Windows 常见安装路径（bin/bash.exe 可直接 spawn）
  // info System32 下的 bash.exe 是 WSL launcher（进入 Linux 子系统执行，环境静默错位），显式剔除
  const candidates = [
    process.env.YUNA_BASH_PATH,
    'C:\\Program Files\\Git\\bin\\bash.exe',
    'C:\\Program Files\\Git\\usr\\bin\\bash.exe',
    'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
    process.env.LOCALAPPDATA
      ? nodePath.join(process.env.LOCALAPPDATA, 'Programs', 'Git', 'bin', 'bash.exe')
      : null,
  ].filter(
    (p): p is string =>
      !!p && !/\\windows\\system32\\/i.test(p),
  );
  for (const candidate of candidates) {
    try {
      // info 运行时探针验证（损坏的 bash.exe 不采纳）
      if (nodeFs.existsSync(candidate) && probeBashExecutable(candidate)) {
        return candidate;
      }
    } catch {
      // info 单个候选探测失败继续
    }
  }
  // info PATH 逐目录查找 bash.exe（覆盖 MSYS/Cygwin 与自定义安装；跳过 System32 WSL launcher）
  const pathDirs = (process.env.PATH ?? '').split(';');
  for (const dir of pathDirs) {
    if (!dir || /\\windows\\system32/i.test(dir)) {
      continue;
    }
    try {
      const candidate = nodePath.join(dir, 'bash.exe');
      if (nodeFs.existsSync(candidate) && probeBashExecutable(candidate)) {
        return candidate;
      }
    } catch {
      // info 单个候选探测失败继续
    }
  }
  return null;
}
