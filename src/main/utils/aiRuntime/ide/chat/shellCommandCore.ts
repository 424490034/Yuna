/**
 * shellCommandCore — agent 命令执行纯核心（洋葱圈 Core 层）
 * Bash 等价工具规格：超时钳制（默认 120s / 上限 600s）、
 * 文件副作用命令阻断（重定向/tee/sed -i/文件系统写命令，强制走 write_file/edit_file 审阅路径）、
 * 输出封顶（保留尾部）、Windows POSIX shell 探测（Git Bash/MSYS/Cygwin）。
 */

import { spawnSync } from 'node:child_process';
import * as nodeFs from 'node:fs';
import * as nodePath from 'node:path';

import { buildMiddleTruncateMeta, formatTruncateNotice } from './toolOutputMetaCore';
import {
  DEFAULT_MAX_LINES,
  truncateHead as truncateHeadWindow,
  truncateHeadBytes,
  truncateTail as truncateTailWindow,
  truncateTailBytes,
} from '../../core/toolOutputTruncateCore';

/** 默认超时（毫秒） */
export const COMMAND_DEFAULT_TIMEOUT_MS = 120_000;

/** 超时上限（毫秒） */
export const COMMAND_MAX_TIMEOUT_MS = 600_000;

/** 输出封顶（字符；stdout/stderr 合计） */
export const COMMAND_MAX_OUTPUT_CHARS = 100_000;

/** 输出行数上限（行/字节双口径的行上限；与统一截断核心缺省一致） */
export const COMMAND_MAX_LINES = DEFAULT_MAX_LINES;

/** 输出累积缓冲上限（字节；超出丢中段，保头尾） */
export const COMMAND_MAX_BUFFER_BYTES = 5 * 1024 * 1024;

/** 单命令输出总字节封顶（运行期超限即杀进程树；防止失控扫描拖垮磁盘与内存） */
export const COMMAND_MAX_TOTAL_OUTPUT_BYTES = 16 * 1024 * 1024;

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
  // info patch / git apply 旁路：要求整份补丁走默认 edit 的审阅与版本保护链
  if (/(?:^|[;&|()]\s*)patch(?:\.exe)?\b/i.test(inspected)) {
    return '禁止用 shell patch 改写文件；请把整份补丁作为默认 edit 的 input（支持审批、快照、版本保护与原子发布）';
  }
  if (/(?:^|[;&|()]\s*)git(?:\s+(?:-[Cc]|--[\w-]+(?:=\S+)?)(?:\s+\S+)?)*\s+apply\b/i.test(inspected)) {
    return '禁止用 shell git apply 改写文件；请把整份补丁作为默认 edit 的 input（支持审批、快照、版本保护与原子发布）';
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
 * 截断命令输出（头尾保留 + 截断提示）：
 * 行/字节物理截断经统一截断核心（A13 行/字节双口径）执行——
 * 头窗保留 20% 预算（早期报错）、尾窗 80%（结尾错误汇总），整行保留不劈开；
 * 巨型单行（minified/堆栈）超窗预算时回退字节窗口，头尾仍都保留；
 * 传入 artifactPath 时提示完整输出落盘位置，否则明确说明未持久化。
 */
export function truncateCommandOutput(
  output: string,
  options?: { artifactPath?: string },
): string {
  if (output.length <= COMMAND_MAX_OUTPUT_CHARS) {
    return output;
  }
  // info 行/字节双口径窗口：头 20% + 尾 80%（早期报错与结尾汇总都不丢）
  const headBudget = Math.floor(COMMAND_MAX_OUTPUT_CHARS * 0.2);
  const tailBudget = COMMAND_MAX_OUTPUT_CHARS - headBudget;
  // info 巨型首行无法以整行承载时回退纯字节头窗（统一截断核心 middle 分支同语义）
  const headWindow = truncateHeadWindow(output, { maxBytes: headBudget, maxLines: COMMAND_MAX_LINES });
  const head =
    headWindow.firstLineExceedsLimit === true || (headWindow.outputLines ?? 0) === 0
      ? truncateHeadBytes(output, headBudget).text
      : headWindow.content;
  const tailWindow = truncateTailWindow(output, { maxBytes: tailBudget, maxLines: COMMAND_MAX_LINES });
  // info 结尾换行会被 tail 窗口计成一行空内容：空内容必须回退字节尾窗，否则尾部丢失
  const tail =
    (tailWindow.outputLines ?? 0) === 0 || tailWindow.content.length === 0
      ? truncateTailBytes(output, tailBudget).text
      : tailWindow.content;
  // info 统一截断元数据提示（B2）：middle 方向给出两端行号区间与重读指引
  const meta = buildMiddleTruncateMeta({ original: output, head, tail });
  const tailStart = Math.max(
    (meta.headLines ?? 0) + 1,
    meta.originalLines - (meta.tailLines ?? 0) + 1,
  );
  const notice = options?.artifactPath
    ? formatTruncateNotice(meta)
    : `[output truncated: middle omitted (${meta.omittedChars} chars); kept lines 1-${meta.headLines} and ${tailStart}-${meta.originalLines} of ${meta.originalLines}; full output not persisted — narrow the query or use a file/glob]`;
  return `${head}\n\n...(middle ${meta.omittedChars} characters omitted)...\n\n${tail}\n${notice}`;
}

/**
 * 头尾环形缓冲：总长超上限时丢中段，保头尾（早期报错与结尾汇总都不丢）。
 */
export class TailBuffer {
  /** 头段分片（保留命令前 20% 字节） */
  private headChunks: Buffer[] = [];
  /** 头段已保留字节 */
  private headBytes = 0;
  /** 尾段分片（保留命令后 80% 字节） */
  private tailChunks: Buffer[] = [];
  /** 尾段已保留字节 */
  private tailBytes = 0;
  /** 历史累计接收字节（含已被丢弃的中段；运行期封顶判定数据源） */
  private seenBytes = 0;

  /** 头段容量（总上限的 20%） */
  private readonly headCap = Math.floor(COMMAND_MAX_BUFFER_BYTES * 0.2);

  /** 尾段容量（总上限的 80%） */
  private readonly tailCap = COMMAND_MAX_BUFFER_BYTES - this.headCap;

  /** 追加字节块（超出上限丢中段，保头尾） */
  append(chunk: Buffer): void {
    this.seenBytes += chunk.length;
    let offset = 0;
    // info 先填头段，头段满后剩余字节进入尾段
    if (this.headBytes < this.headCap) {
      const remaining = this.headCap - this.headBytes;
      const take = Math.min(remaining, chunk.length);
      const headPart = chunk.subarray(0, take);
      this.headChunks.push(headPart);
      this.headBytes += headPart.length;
      offset = take;
    }
    if (offset < chunk.length) {
      const tailPart = chunk.subarray(offset);
      this.tailChunks.push(tailPart);
      this.tailBytes += tailPart.length;
      while (this.tailBytes > this.tailCap && this.tailChunks.length > 1) {
        const dropped = this.tailChunks.shift();
        this.tailBytes -= dropped?.length ?? 0;
      }
    }
  }

  /** 历史累计接收字节（stdout 与 stderr 分实例时由调用方合计） */
  get totalBytesSeen(): number {
    return this.seenBytes;
  }

  /** 合并头尾字节（中段已丢弃；用于最终解码与截断） */
  toBuffer(): Buffer {
    return Buffer.concat([...this.headChunks, ...this.tailChunks]);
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
  // info 动态探测：注册表 InstallPath（HKLM 64/32 位 + HKCU）与 where git 反推根目录，
  // info 覆盖任意盘符安装（如 D:\git\Git），与终端 Profile 探测保持同一设计
  const gitRoots = listGitInstallRootsFromWindows();
  // info Git for Windows 常见安装路径（bin/bash.exe 可直接 spawn）
  // info System32 下的 bash.exe 是 WSL launcher（进入 Linux 子系统执行，环境静默错位），显式剔除
  const candidates = [
    process.env.YUNA_BASH_PATH,
    ...gitRoots.map((root) => nodePath.join(root, 'bin', 'bash.exe')),
    ...gitRoots.map((root) => nodePath.join(root, 'usr', 'bin', 'bash.exe')),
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

/** 注册表 InstallPath 查询结果行（REG_SZ 等）解析 */
const REG_VALUE_LINE_PATTERN = /^(.*?)\s+REG_\w+\s+(.*)$/;

/**
 * 通过 reg.exe 查询注册表值
 * @param hive 注册表蜂巢（HKLM/HKCU）
 * @param subKey 子键路径
 * @param valueName 值名
 * @returns 值内容；查询失败返回 null
 */
function readWindowsRegistryValue(hive: 'HKLM' | 'HKCU', subKey: string, valueName: string): string | null {
  try {
    const result = spawnSync('reg.exe', ['query', `${hive}\\${subKey}`, '/v', valueName], {
      windowsHide: true,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    if (result.status !== 0 || typeof result.stdout !== 'string') {
      return null;
    }
    for (const line of result.stdout.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed.includes('REG_')) {
        continue;
      }
      const match = trimmed.match(REG_VALUE_LINE_PATTERN);
      if (match?.[2]) {
        return match[2].trim() || null;
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 通过 where.exe 定位 git.exe，反推 Git 安装根目录
 * @returns git.exe 绝对路径；未找到返回 null
 */
function findGitExeOnPath(): string | null {
  try {
    const result = spawnSync('where.exe', ['git.exe'], {
      windowsHide: true,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    if (result.status !== 0 || typeof result.stdout !== 'string') {
      return null;
    }
    const first = result.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean);
    return first || null;
  } catch {
    return null;
  }
}

/**
 * 从 git.exe 绝对路径反推 Git 安装根目录：
 * `<root>\cmd\git.exe` → root；`<root>\bin\git.exe` → root；
 * `<root>\usr\bin\git.exe` / `<root>\mingw64\bin\git.exe` → root；
 * 其他形态回退父目录的父目录
 */
export function gitInstallRootFromExePath(gitExePath: string): string {
  const parent = nodePath.dirname(nodePath.resolve(gitExePath));
  const parentName = nodePath.basename(parent).toLowerCase();
  if (parentName === 'cmd') {
    return nodePath.dirname(parent);
  }
  if (parentName === 'bin') {
    const grandparent = nodePath.dirname(parent);
    const grandparentName = nodePath.basename(grandparent).toLowerCase();
    if (grandparentName === 'usr' || grandparentName === 'mingw64' || grandparentName === 'mingw32') {
      return nodePath.dirname(grandparent);
    }
    return grandparent;
  }
  return nodePath.dirname(parent);
}

/**
 * 汇总 Git for Windows 候选安装根目录（去重）：
 * 注册表 InstallPath（HKLM 原生 + WOW6432Node 32 位镜像 + HKCU）优先，
 * where git 反推根目录次之——不依赖 PATH 中的 bash.exe、不写死盘符
 * @returns 根目录绝对路径列表；探测失败返回空数组
 */
export function listGitInstallRootsFromWindows(): string[] {
  if (process.platform !== 'win32') {
    return [];
  }
  const roots: string[] = [];
  const seen = new Set<string>();
  const push = (root: string | null): void => {
    if (!root) {
      return;
    }
    const resolved = nodePath.resolve(root);
    if (seen.has(resolved.toLowerCase())) {
      return;
    }
    seen.add(resolved.toLowerCase());
    roots.push(resolved);
  };
  // info 注册表：HKLM 原生视图 + WOW6432Node（32 位安装落在镜像键）+ HKCU（per-user 安装）
  push(readWindowsRegistryValue('HKLM', 'SOFTWARE\\GitForWindows', 'InstallPath'));
  push(readWindowsRegistryValue('HKLM', 'SOFTWARE\\WOW6432Node\\GitForWindows', 'InstallPath'));
  push(readWindowsRegistryValue('HKCU', 'Software\\GitForWindows', 'InstallPath'));
  // info where git 反推：覆盖便携版/未写注册表的安装
  const gitExe = findGitExeOnPath();
  if (gitExe) {
    push(gitInstallRootFromExePath(gitExe));
  }
  return roots;
}
