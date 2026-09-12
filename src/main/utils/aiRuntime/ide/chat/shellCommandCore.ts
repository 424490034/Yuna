/**
 * shellCommandCore — agent 命令执行纯核心（洋葱圈 Core 层）
 * Bash 等价工具规格：超时钳制（默认 120s / 上限 600s）、
 * 文件副作用命令阻断（重定向/tee/sed -i/文件系统写命令，强制走 write_file/edit_file 审阅路径）、
 * 输出封顶（保留尾部）、Windows POSIX shell 探测（Git Bash/MSYS/Cygwin）。
 */

import * as nodeFs from 'node:fs';
import * as nodePath from 'node:path';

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
 * @returns 通过返回 null；违规返回原因
 */
export function checkCommandSideEffects(command: string): string | null {
  const trimmed = command.trim();
  if (!trimmed) {
    return '命令为空';
  }
  // info 剥离引号段（单/双引号内的 > 不算重定向），剩余部分做副作用检测
  const outsideQuotes = command.replace(/"[^"]*"|'[^']*'/g, '""');
  // info 重定向（> >> 2> &>）与 tee 写文件
  if (/(^|[\s;|&])>{1,2}\s*\S/.test(outsideQuotes) || /\btee\b/.test(outsideQuotes)) {
    return '命令包含文件重定向/tee；文件写入请改用 write_file 或 edit_file（支持审阅与回滚）';
  }
  // info sed -i 就地改写
  if (/\bsed\b[^\n|;]*\s-i\b/.test(outsideQuotes)) {
    return '禁止 sed -i 就地改写文件；请改用 edit_file（支持审阅与回滚）';
  }
  // info perl 就地改写（-i / -pi）
  if (/\bperl\b[^\n|;]*\s-(i|pi)\b/.test(outsideQuotes)) {
    return '禁止 perl -i 就地改写文件；请改用 edit_file（支持审阅与回滚）';
  }
  // info 文件系统写命令（创建/移动/复制/删除，绕过审阅路径）
  if (/\b(rm|rmdir|mv|cp|touch|mkdir)\b/.test(outsideQuotes)) {
    return '命令包含文件系统写操作（rm/mv/cp/touch/mkdir）；请改用 write_file/edit_file 管理文件（支持审阅与回滚）';
  }
  // info PowerShell 文件写入 cmdlet（Windows shell 场景）
  if (/\b(Set-Content|Add-Content|Out-File|Remove-Item|New-Item)\b/.test(outsideQuotes)) {
    return '命令包含 PowerShell 文件写入操作；请改用 write_file/edit_file（支持审阅与回滚）';
  }
  return null;
}

/** 钳制超时到合法区间 */
export function clampCommandTimeout(timeoutMs?: number): number {
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return COMMAND_DEFAULT_TIMEOUT_MS;
  }
  return Math.min(Math.floor(timeoutMs), COMMAND_MAX_TIMEOUT_MS);
}

/**
 * 截断命令输出（保留尾部 + 截断提示；对齐 Async 环形缓冲语义——
 * 构建/测试的报错信息通常位于输出尾部）
 */
export function truncateCommandOutput(output: string): string {
  if (output.length <= COMMAND_MAX_OUTPUT_CHARS) {
    return output;
  }
  const omitted = output.length - COMMAND_MAX_OUTPUT_CHARS;
  return `…（头部 ${omitted} 字符已省略）\n${output.slice(-COMMAND_MAX_OUTPUT_CHARS)}\n…（输出超限，保留尾部 ${COMMAND_MAX_OUTPUT_CHARS} 字符）`;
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

/** 未缓存探测实现 */
function detectWindowsPosixShellUncached(): string | null {
  // info Git for Windows 常见安装路径（bin/bash.exe 可直接 spawn，无需 login shell）
  const candidates = [
    process.env.YUNA_BASH_PATH,
    'C:\\Program Files\\Git\\bin\\bash.exe',
    'C:\\Program Files\\Git\\usr\\bin\\bash.exe',
    'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
    process.env.LOCALAPPDATA
      ? nodePath.join(process.env.LOCALAPPDATA, 'Programs', 'Git', 'bin', 'bash.exe')
      : null,
  ].filter((p): p is string => !!p);
  for (const candidate of candidates) {
    try {
      if (nodeFs.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // info 单个候选探测失败继续
    }
  }
  // info PATH 逐目录查找 bash.exe（覆盖 MSYS/Cygwin 与自定义安装）
  const pathDirs = (process.env.PATH ?? '').split(';');
  for (const dir of pathDirs) {
    if (!dir) {
      continue;
    }
    try {
      const candidate = nodePath.join(dir, 'bash.exe');
      if (nodeFs.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // info 单个候选探测失败继续
    }
  }
  return null;
}
