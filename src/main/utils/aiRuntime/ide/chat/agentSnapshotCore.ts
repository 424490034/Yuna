/**
 * agentSnapshotCore — IDE agent 文件快照纯逻辑（会话登记 + unified diff 生成/应用）
 *
 * 无 fs/Electron 依赖，供 agentSnapshotService 落地与单测使用。
 * - 快照登记：agent 写文件前记录原内容（首写为准），回合结束生成 pendingAgentPatches
 * - apply：条目出 pending 列表（变更生效）
 * - keep：条目出 pending 列表（变更保留，快照清除）
 * - revert：条目出 pending 列表（恢复原内容，快照清除，由 service 执行磁盘写回）
 */

/** 快照条目（agent 写文件前的原始内容） */
export interface SnapshotEntry {
  /** 工作区相对路径（正斜杠） */
  relPath: string;
  /** 文件绝对路径 */
  absPath: string;
  /** 写入前的文件内容（新文件为 null） */
  previousContent: string | null;
  /** 写入前文件是否存在 */
  previousExists: boolean;
  /** 登记时检测到的文件编码（回滚写回用；旧条目缺省 utf8） */
  encoding?: string;
  /** 快照创建时间 */
  createdAt: number;
}

/** 会话快照登记表（threadId 维度由 service 管理，此处单会话内） */
export interface SnapshotSession {
  /** pending 条目（按登记顺序） */
  entries: SnapshotEntry[];
}

/** 创建空会话登记表 */
export function createSnapshotSession(): SnapshotSession {
  return { entries: [] };
}

/**
 * 登记快照（同 relPath 首写为准：重复登记不覆盖——回滚语义=回到本轮首次写之前）
 * @param session 会话登记表（原地修改）
 * @returns 登记后的全量条目
 */
export function registerSnapshot(
  session: SnapshotSession,
  relPath: string,
  absPath: string,
  previousContent: string | null,
  previousExists: boolean,
  encoding?: string,
): SnapshotEntry[] {
  const normalized = relPath.replace(/\\/g, '/');
  if (session.entries.some((e) => e.relPath === normalized)) {
    return session.entries;
  }
  session.entries.push({
    relPath: normalized,
    absPath,
    previousContent,
    previousExists,
    ...(encoding ? { encoding } : {}),
    createdAt: Date.now(),
  });
  return session.entries;
}

/**
 * apply：条目移出 pending（变更已被用户确认应用）
 * @returns apply 后的 pending 条目
 */
export function applySnapshot(session: SnapshotSession, relPath: string): SnapshotEntry[] {
  const normalized = relPath.replace(/\\/g, '/');
  session.entries = session.entries.filter((e) => e.relPath !== normalized);
  return session.entries;
}

/**
 * keep：条目移出 pending（变更保留、快照清除）
 * @returns keep 后的 pending 条目
 */
export function keepSnapshot(session: SnapshotSession, relPath: string): SnapshotEntry[] {
  return applySnapshot(session, relPath);
}

/** 生成 pending 补丁条目 id（patch-<随机>） */
function makePatchId(): string {
  return `patch-${Math.random().toString(36).slice(2, 10)}`;
}

/** unified diff 行前缀常量 */
const HUNK_HEADER_RE = /^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/;

/** 行级 diff 的默认上下文行数 */
const DEFAULT_DIFF_CONTEXT = 2;

/** LCS 动态规划单元格预算（Uint32Array，1M 单元格约 4MB，超出退化为区间替换） */
const DEFAULT_MAX_LCS_CELLS = 1_000_000;

/** 行级 diff 操作 */
interface DiffOp {
  type: 'same' | 'del' | 'add';
  line: string;
}

/** 行级 diff 选项 */
export interface UnifiedDiffOptions {
  context?: number;
  maxLcsCells?: number;
}

/** 计算两段行序列的编辑操作（公共前后缀裁剪 + 有界 LCS / 区间替换回退） */
function diffLines(
  oldLines: readonly string[],
  newLines: readonly string[],
  maxLcsCells: number,
): DiffOp[] {
  // info 公共前后缀裁剪：单点编辑在 10k 行文件中只剩 1×1 单元格，避免整文件 LCS
  let prefix = 0;
  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  ) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const oldMid = oldLines.slice(prefix, oldLines.length - suffix);
  const newMid = newLines.slice(prefix, newLines.length - suffix);
  const ops: DiffOp[] = [];
  for (let i = 0; i < prefix; i += 1) {
    ops.push({ type: 'same', line: oldLines[i] });
  }
  const rows = oldMid.length;
  const cols = newMid.length;
  if (rows === 0 || cols === 0 || (rows + 1) * (cols + 1) > maxLcsCells) {
    // info 空间预算不足：中段整体替换（前后缀仍精确保留，不污染 hunk 头行号）
    for (const line of oldMid) ops.push({ type: 'del', line });
    for (const line of newMid) ops.push({ type: 'add', line });
  } else {
    const width = cols + 1;
    const dp = new Uint32Array((rows + 1) * width);
    for (let i = rows - 1; i >= 0; i -= 1) {
      for (let j = cols - 1; j >= 0; j -= 1) {
        const index = i * width + j;
        dp[index] =
          oldMid[i] === newMid[j]
            ? dp[(i + 1) * width + j + 1] + 1
            : Math.max(dp[(i + 1) * width + j], dp[index + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < rows && j < cols) {
      if (oldMid[i] === newMid[j]) {
        ops.push({ type: 'same', line: oldMid[i] });
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
        ops.push({ type: 'del', line: oldMid[i] });
        i += 1;
      } else {
        ops.push({ type: 'add', line: newMid[j] });
        j += 1;
      }
    }
    while (i < rows) {
      ops.push({ type: 'del', line: oldMid[i] });
      i += 1;
    }
    while (j < cols) {
      ops.push({ type: 'add', line: newMid[j] });
      j += 1;
    }
  }
  for (let i = oldLines.length - suffix; i < oldLines.length; i += 1) {
    ops.push({ type: 'same', line: oldLines[i] });
  }
  return ops;
}

/** 把操作序列聚合为 hunk 文本 */
function renderHunks(
  relPath: string,
  ops: readonly DiffOp[],
  isNewFile: boolean,
  context: number,
): string {
  if (ops.every((op) => op.type === 'same')) {
    return '';
  }
  const changedIdx: number[] = [];
  for (let k = 0; k < ops.length; k += 1) {
    if (ops[k].type !== 'same') {
      changedIdx.push(k);
    }
  }
  // info 分组：相邻变更（间隔 ≤ 2*context）合并为一个 hunk
  const groups: number[][] = [];
  let currentGroup: number[] = [];
  let prevIdx = -10;
  for (const idx of changedIdx) {
    if (idx - prevIdx > context * 2 + 1) {
      if (currentGroup.length > 0) {
        groups.push(currentGroup);
      }
      currentGroup = [];
    }
    currentGroup.push(idx);
    prevIdx = idx;
  }
  if (currentGroup.length > 0) {
    groups.push(currentGroup);
  }
  const hunks: string[] = [];
  for (const group of groups) {
    const start = Math.max(0, group[0] - context);
    const end = Math.min(ops.length - 1, group[group.length - 1] + context);
    // info hunk 前的 old/new 行数（多 hunk 含删除/新增时行号按各自侧累计，不能直接用操作下标）
    let oldBefore = 0;
    let newBefore = 0;
    for (let k = 0; k < start; k += 1) {
      const op = ops[k];
      if (op.type === 'same' || op.type === 'del') {
        oldBefore += 1;
      }
      if (op.type === 'same' || op.type === 'add') {
        newBefore += 1;
      }
    }
    let oldCount = 0;
    let newCount = 0;
    for (let k = start; k <= end; k += 1) {
      const op = ops[k];
      if (op.type === 'same' || op.type === 'del') {
        oldCount += 1;
      }
      if (op.type === 'same' || op.type === 'add') {
        newCount += 1;
      }
    }
    const oldStart = oldCount === 0 ? 0 : oldBefore + 1;
    const newStart = newCount === 0 ? 0 : newBefore + 1;
    const hunkLines = [
      `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`,
      ...ops.slice(start, end + 1).map((op) =>
        op.type === 'same' ? ` ${op.line}` : op.type === 'del' ? `-${op.line}` : `+${op.line}`,
      ),
    ];
    hunks.push(...hunkLines);
  }
  const header = [`--- ${isNewFile ? '/dev/null' : `a/${relPath}`}`, `+++ b/${relPath}`];
  return [...header, ...hunks].join('\n');
}

/**
 * 生成 unified diff（行级 LCS + 上下文 hunk）。
 * 公共前后缀裁剪使大文件单点编辑只做局部 LCS；超出单元格预算时中段退化为区间替换。
 * @param relPath 相对路径
 * @param previous 原内容（null = 新文件）
 * @param current 新内容
 * @param options 上下文行数与 LCS 单元格预算
 */
export function buildUnifiedDiff(
  relPath: string,
  previous: string | null,
  current: string,
  options?: UnifiedDiffOptions,
): string {
  const oldLines = previous === null ? [] : previous.split('\n');
  const newLines = current.split('\n');
  const ops = diffLines(
    oldLines,
    newLines,
    options?.maxLcsCells ?? DEFAULT_MAX_LCS_CELLS,
  );
  return renderHunks(
    relPath,
    ops,
    previous === null,
    options?.context ?? DEFAULT_DIFF_CONTEXT,
  );
}

/** 已知编辑区间（magic 精确替换场景：只按区间生成 hunk，不 diff 全文） */
export interface EditDiffRange {
  /** 原文起始行（1 基） */
  startLine: number;
  /** 原文被替换的行数 */
  oldLineCount: number;
  /** 替换进去的新行（LF 域） */
  newLines: readonly string[];
}

/** 区间 diff 选项 */
export interface RangeDiffOptions {
  context?: number;
}

/**
 * 按已知编辑区间生成 unified diff：只输出区间及邻域上下文，
 * 复杂度与改动规模成正比，避免对 10k 行文件做全文 LCS。
 * @param relPath 相对路径
 * @param previous 原内容（null = 新文件）
 * @param ranges 编辑区间（按 startLine 升序；重叠区间会被跳过）
 * @param options 上下文行数
 */
export function buildRangeUnifiedDiff(
  relPath: string,
  previous: string | null,
  ranges: readonly EditDiffRange[],
  options?: RangeDiffOptions,
): string {
  const oldLines = previous === null ? [] : previous.split('\n');
  const context = options?.context ?? 3;
  const hunks: string[] = [];
  let consumedOld = 0;
  let newLineOffset = 0;
  for (const range of [...ranges].sort((left, right) => left.startLine - right.startLine)) {
    const oldFrom = Math.max(0, range.startLine - 1);
    const oldCount = Math.max(0, range.oldLineCount);
    const oldTo = oldFrom + oldCount;
    if (oldFrom < consumedOld || oldTo > oldLines.length) {
      continue;
    }
    const unchanged =
      oldCount === range.newLines.length &&
      range.newLines.every((line, index) => line === oldLines[oldFrom + index]);
    if (unchanged) {
      continue;
    }
    const contextBefore = Math.min(context, oldFrom - consumedOld);
    const contextAfter = Math.min(context, oldLines.length - oldTo);
    const oldStart = oldFrom - contextBefore + 1;
    const hunkOldCount = contextBefore + oldCount + contextAfter;
    const hunkNewCount = contextBefore + range.newLines.length + contextAfter;
    const hunkOldStart = hunkOldCount === 0 ? 0 : oldStart;
    const hunkNewStart = hunkNewCount === 0 ? 0 : oldFrom - contextBefore + 1 + newLineOffset;
    const lines: string[] = [];
    for (let i = oldFrom - contextBefore; i < oldFrom; i += 1) {
      lines.push(` ${oldLines[i]}`);
    }
    for (let i = oldFrom; i < oldTo; i += 1) {
      lines.push(`-${oldLines[i]}`);
    }
    for (const line of range.newLines) {
      lines.push(`+${line}`);
    }
    for (let i = oldTo; i < oldTo + contextAfter; i += 1) {
      lines.push(` ${oldLines[i]}`);
    }
    hunks.push(
      `@@ -${hunkOldStart},${hunkOldCount} +${hunkNewStart},${hunkNewCount} @@`,
      ...lines,
    );
    consumedOld = oldTo + contextAfter;
    newLineOffset += range.newLines.length - oldCount;
  }
  if (hunks.length === 0) {
    return '';
  }
  const header = [`--- ${previous === null ? '/dev/null' : `a/${relPath}`}`, `+++ b/${relPath}`];
  return [...header, ...hunks].join('\n');
}

/** hunk 头解析（@@ -o,oc +n,nc @@） */
const HUNK_META_RE = /^@@ -(\d+),(\d+) \+(\d+),(\d+) @@/;

/**
 * 构造逆 unified diff（单 hunk 撤销用）：交换 +/- 行，hunk 头 old/new 行号互换
 * 文件头（---/+++）与 no-newline 标记保持原样
 * @param chunk unified diff 文本（可含多个 hunk）
 */
export function buildInverseUnifiedDiff(chunk: string): string {
  return chunk
    .split('\n')
    .map((line) => {
      if (line.startsWith('@@')) {
        const m = HUNK_META_RE.exec(line);
        if (!m) {
          return line;
        }
        // info 逆补丁的 old 侧是原补丁的 new 侧（行号/计数互换）
        return `@@ -${m[3]},${m[4]} +${m[1]},${m[2]} @@`;
      }
      if (line.startsWith('---') || line.startsWith('+++') || line.startsWith('\\')) {
        return line;
      }
      if (line.startsWith('+')) {
        return `-${line.slice(1)}`;
      }
      if (line.startsWith('-')) {
        return `+${line.slice(1)}`;
      }
      return line;
    })
    .join('\n');
}

/** 解析后的 hunk 结构 */
export interface ParsedHunk {
  oldStart: number;
  lines: string[];
}

/**
 * 容忍尾随空白的行比较（上下文/删除行校验专用）：
 * chunk 与文件侧 trimEnd 后相等即视为匹配。模型生成/用户编辑常引入尾随空格漂移，
 * 严格逐字节比较会让 expected/got 显示一致却判 mismatch（截断片段看不出不可见差异）。
 * 前导空白不放松：缩进是代码语义，错位应用风险不可接受
 */
const linesMatchTolerantTrailing = (chunkLine: string, fileLine: string): boolean =>
  chunkLine.trimEnd() === fileLine.trimEnd();

/**
 * 应用 unified diff 到文本内容（上下文行校验 + 顺序应用）
 * @param previous 原内容（null 视为空文件）
 * @returns 应用结果（失败时 ok=false 防错位应用）
 */
export function applyUnifiedDiff(
  previous: string | null,
  diff: string,
): { ok: boolean; content?: string; error?: string } {
  // info 比较域统一：chunk 与基线都在 LF 域（chunk 入口 CRLF→LF 归一后，基线同样归一，
  // info 否则 CRLF 文件的基线行尾带 \r 与归一后的 chunk 永远 mismatch——上轮回归）；
  // info 结果按基线行尾风格还原（hadCrlf → \n 还原 \r\n），写回后行尾保持不变；
  // info 混合行尾文件近似处理：只要含任一 \r\n 即整文件按 CRLF 还原（不做逐行判定）
  const hadCrlf = (previous ?? '').includes('\r\n');
  // info 入口归一：CRLF→LF；尾部换行产生的空段移除
  // info （split 伪影不参与上下文校验），hunk 中间的空上下文行语义保留
  const lines = diff.replace(/\r\n/g, '\n').split('\n');
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  // info 新文件（previous=null）从空行集开始；已有文件 split 出行集（LF 域）
  const fileLines = previous === null ? [] : previous.replace(/\r\n/g, '\n').split('\n');
  const result: string[] = [];
  let fileIndex = 0;

  for (const line of lines) {
    const hunkMatch = HUNK_HEADER_RE.exec(line);
    if (hunkMatch) {
      // info hunk 头：跳过文件行到 hunk 声明的 oldStart（1-based）
      const oldStart = parseInt(hunkMatch[1], 10);
      const target = Math.max(0, oldStart - 1);
      if (target < fileIndex) {
        return { ok: false, error: 'hunk-overlap' };
      }
      while (fileIndex < target) {
        result.push(fileLines[fileIndex]);
        fileIndex += 1;
      }
      continue;
    }
    if (
      line.startsWith('diff ') ||
      line.startsWith('index ') ||
      line.startsWith('--- ') ||
      line.startsWith('+++ ')
    ) {
      continue;
    }
    if (line.startsWith(' ')) {
      // info 上下文行校验（容忍尾随空白；内容不一致视为应用失败，带期望/实际片段便于定位漂移来源）
      const gotLine = fileLines[fileIndex] ?? '';
      if (!linesMatchTolerantTrailing(line.slice(1), gotLine)) {
        return {
          ok: false,
          error: `context-mismatch at line ${fileIndex + 1} (expected ${JSON.stringify(line.slice(1)).slice(0, 80)}, got ${JSON.stringify(gotLine).slice(0, 80)})`,
        };
      }
      result.push(gotLine);
      fileIndex += 1;
      continue;
    }
    if (line.startsWith('+')) {
      result.push(line.slice(1));
      continue;
    }
    if (line.startsWith('-')) {
      // info 删除行校验（容忍尾随空白）
      const gotLine = fileLines[fileIndex] ?? '';
      if (!linesMatchTolerantTrailing(line.slice(1), gotLine)) {
        return {
          ok: false,
          error: `delete-mismatch at line ${fileIndex + 1} (expected ${JSON.stringify(line.slice(1)).slice(0, 80)}, got ${JSON.stringify(gotLine).slice(0, 80)})`,
        };
      }
      fileIndex += 1;
      continue;
    }
    // info 空行（上下文为空行的简写形式）
    if (line === '') {
      const gotLine = fileLines[fileIndex] ?? '';
      if (!linesMatchTolerantTrailing('', gotLine)) {
        return { ok: false, error: `context-mismatch at line ${fileIndex + 1}` };
      }
      result.push(gotLine);
      fileIndex += 1;
    }
  }
  // info 追加剩余文件行
  while (fileIndex < fileLines.length) {
    result.push(fileLines[fileIndex]);
    fileIndex += 1;
  }
  // info 结果按基线行尾风格还原（CRLF 文件写回保持 CRLF）
  const content = result.join('\n');
  return { ok: true, content: hadCrlf ? content.replace(/\n/g, '\r\n') : content };
}

/** 过期补丁错误码（精确匹配）：补丁与文件当前状态不匹配，应用动作应视同已应用 */
const STALE_PATCH_ERROR_CODES = new Set<string>([
  'hunk-overlap',
  'file-modified-since-snapshot',
  'file-exists-with-different-content',
]);

/** 过期补丁错误前缀：上下文/删除行校验失败（错误串携带行号与期望/实际片段） */
const STALE_PATCH_ERROR_PREFIXES = ['context-mismatch', 'delete-mismatch'];

/**
 * 判定补丁应用失败是否属「过期」：补丁上下文/基线已与文件当前状态不匹配。
 *
 * 过期时 agent 的变更通常已在盘上（或已被用户改写），应用动作应视同已应用放过并清除
 * pending，不再阻塞审阅面板；环境/IO 类错误（无工作区、写盘失败等）不在此列，仍需显式报错。
 */
export function isStalePatchError(error?: string): boolean {
  if (!error) {
    return false;
  }
  if (STALE_PATCH_ERROR_CODES.has(error)) {
    return true;
  }
  return STALE_PATCH_ERROR_PREFIXES.some((prefix) => error.startsWith(prefix));
}

/** 渲染层 AgentPendingPatch 契约同构 */
export interface PendingPatchView {
  id: string;
  chunk: string;
  relPath: string | null;
}

/**
 * 从快照条目生成 pendingAgentPatches（done 事件载荷）
 * @param entries 快照条目
 * @param currentContentOf 按条目取当前内容（service 注入异步 fs 读取；null=文件已消失）
 */
export async function buildPendingPatches(
  entries: SnapshotEntry[],
  currentContentOf: (entry: SnapshotEntry) => Promise<string | null>,
  options?: { totalCharsBudget?: number },
): Promise<PendingPatchView[]> {
  const patches: PendingPatchView[] = [];
  const totalBudget = options?.totalCharsBudget ?? Number.POSITIVE_INFINITY;
  let usedChars = 0;
  for (const entry of entries) {
    let current = await currentContentOf(entry);
    if (current === null) {
      // info 文件已消失（命令/工具删除）：以空内容生成全量删除 diff 纳入审阅（
      // recordBashWorkspaceSnapshots nextContent:'' 语义）。previousContent 用 null 判空：
      // 登记过的空文件（''）被删除时 previous='' → diff('',''）为空 → 无 chunk 可展示，
      // 审阅面板无入口（revertFileToSnapshot 仍可整条恢复），属展示层已知边界
      if (!entry.previousExists || entry.previousContent === null) {
        continue;
      }
      current = '';
    }
    const chunk = buildUnifiedDiff(entry.relPath, entry.previousContent, current);
    if (!chunk) {
      continue;
    }
    // 总预算：单文件 diff 超预算时截断该补丁内容并停止继续计算（保留已生成的最小信息）
    if (usedChars + chunk.length > totalBudget) {
      const remain = Math.max(0, totalBudget - usedChars);
      if (remain > 0) {
        patches.push({ id: makePatchId(), chunk: chunk.slice(0, remain), relPath: entry.relPath });
      }
      break;
    }
    usedChars += chunk.length;
    patches.push({ id: makePatchId(), chunk, relPath: entry.relPath });
  }
  return patches;
}
