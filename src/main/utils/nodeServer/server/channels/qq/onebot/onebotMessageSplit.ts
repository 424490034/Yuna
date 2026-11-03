// src/main/utils/nodeServer/server/channels/qq/onebot/onebotMessageSplit.ts
// info 超长出站消息切分纯核心：默认 1700 字，代码块/表格感知切分（无 IO）

// info 默认分段长度上限
export const ONEBOT_SPLIT_LIMIT = 1700;

// info 判断某行是否属于 markdown 表格行
function isTableRow(line: string): boolean {
  return line.trimStart().startsWith('|');
}

// info 判断某行是否为代码块围栏
function isFenceLine(line: string): boolean {
  return line.trimStart().startsWith('```');
}

// info 安全切点描述
interface SafeCut {
  // info 切分位置（分段取该位置之前的文本）
  index: number;
  // info 切点处的换行符是否随切分消费（决定分段可否用换行无损还原）
  consumeNewline: boolean;
}

// info 顶层结构单元
interface TextUnit {
  // info 单元文本
  text: string;
  // info 是否为代码块单元
  isCode: boolean;
}

/**
 * 计算文本在 limit 内的安全切点：
 * 优先取 limit 内最后一个换行；若切点处于未闭合代码块或表格行内，
 * 回退到该结构起始行；无法回退时扩展到下一个换行，仍无则硬切。
 */
function findSafeCut(text: string, limit: number): SafeCut {
  // info 硬切兜底位置
  const hardEnd = Math.min(limit, text.length);
  // info limit 内最后一个换行位置
  const cut = text.lastIndexOf('\n', hardEnd);
  if (cut <= 0) {
    // info 无换行可用：硬切
    return { index: hardEnd, consumeNewline: false };
  }
  // info 切点前文本
  const before = text.slice(0, cut);
  // info 切点前代码块围栏数：奇数说明切在代码块内
  const fences = (before.match(/```/g) ?? []).length;
  const inFence = fences % 2 === 1;
  // info 切点前最后一行
  const linesBefore = before.split('\n');
  const lastLine = linesBefore[linesBefore.length - 1] ?? '';
  // info 切点后首行
  const nextLine = text.slice(cut + 1).split('\n')[0] ?? '';
  // info 切点前后均为表格行时视为切在表格中间
  const inTable = isTableRow(lastLine) && isTableRow(nextLine);
  if (!inFence && !inTable) {
    return { index: cut, consumeNewline: true };
  }
  // info 回退：找结构起点（最后一个围栏行首 / 表格块首行首）
  const lines = text.slice(0, hardEnd).split('\n');
  let acc = 0;
  let boundary = -1;
  for (let i = 0; i < lines.length; i += 1) {
    // info 当前行首偏移
    const lineStart = acc;
    // info 当前行内容
    const line = lines[i];
    if (inFence && isFenceLine(line)) {
      boundary = lineStart;
    }
    if (inTable && !isTableRow(line) && i + 1 < lines.length && isTableRow(lines[i + 1])) {
      boundary = acc + line.length + 1;
    }
    acc += line.length + 1;
  }
  if (boundary <= 0 || boundary >= cut) {
    // info 回退无收益：扩展到下一个换行处，保证分段可无损还原
    const nextBreak = text.indexOf('\n', cut + 1);
    if (nextBreak >= 0) {
      return { index: nextBreak, consumeNewline: true };
    }
    // info 全文无更多换行：硬切
    return { index: hardEnd, consumeNewline: false };
  }
  return { index: boundary, consumeNewline: true };
}

// info 按代码块围栏将文本分解为顶层单元序列（代码块整体为原子单元）
function splitTopLevelUnits(text: string): TextUnit[] {
  // info 按行拆分结果
  const lines = text.split('\n');
  // info 普通文本行缓冲
  let plainLines: string[] = [];
  // info 进行中的代码块行缓冲（null 表示当前不在代码块内）
  let codeLines: string[] | null = null;
  // info 分解结果
  const units: TextUnit[] = [];
  for (const line of lines) {
    if (codeLines !== null) {
      codeLines.push(line);
      if (isFenceLine(line)) {
        units.push({ text: codeLines.join('\n'), isCode: true });
        codeLines = null;
      }
      continue;
    }
    if (isFenceLine(line)) {
      if (plainLines.length > 0) {
        units.push({ text: plainLines.join('\n'), isCode: false });
        plainLines = [];
      }
      codeLines = [line];
      continue;
    }
    plainLines.push(line);
  }
  if (codeLines !== null) {
    // info 未闭合代码块：整体作为代码单元
    units.push({ text: codeLines.join('\n'), isCode: true });
    return units;
  }
  if (plainLines.length > 0) {
    units.push({ text: plainLines.join('\n'), isCode: false });
  }
  return units;
}

// info 通用文本切分：换行感知优先，切点处换行被消费以保证分段可无损还原
function splitPlainText(text: string, maxLength: number): string[] {
  // info 分段结果
  const chunks: string[] = [];
  // info 剩余待切文本
  let rest = text.trim();
  while (rest.length > maxLength) {
    // info 当前安全切点
    const cut = findSafeCut(rest, maxLength);
    // info 防御：切点无进展时强制按上限硬切
    const safeCut: SafeCut = cut.index > 0 ? cut : { index: maxLength, consumeNewline: false };
    // info 当前分段内容
    const piece = rest.slice(0, safeCut.index).trim();
    if (piece) {
      chunks.push(piece);
    }
    rest = (safeCut.consumeNewline ? rest.slice(safeCut.index + 1) : rest.slice(safeCut.index)).trim();
  }
  if (rest) {
    chunks.push(rest);
  }
  return chunks;
}

// info 按上限切分出站文本：代码块独立成段，结构感知优先，硬切兜底
export function splitOutboundMessage(text: string, maxLength: number = ONEBOT_SPLIT_LIMIT): string[] {
  const trimmed = text.trim();
  if (!trimmed) {
    return [];
  }
  // info 顶层结构单元序列
  const units = splitTopLevelUnits(trimmed);
  // info 无代码块且总长不超上限：整体单段
  if (units.length === 1 && !units[0].isCode && units[0].text.length <= maxLength) {
    return [trimmed];
  }
  // info 分段结果
  const chunks: string[] = [];
  // info 待合并的纯文本片段
  let pendingParts: string[] = [];
  // info 待合并片段总长（含片段间换行）
  let pendingLength = 0;
  // info 将待合并片段落盘为一个分段
  const flushPending = (): void => {
    if (pendingParts.length > 0) {
      chunks.push(pendingParts.join('\n'));
      pendingParts = [];
      pendingLength = 0;
    }
  };
  for (const unit of units) {
    if (unit.isCode) {
      // info 代码块边界：先落盘已积累文本
      flushPending();
      if (unit.text.length <= maxLength) {
        // info 代码块整体不超上限：独立成段
        chunks.push(unit.text);
      } else {
        // info 代码块本身超上限：内部切分
        for (const piece of splitPlainText(unit.text, maxLength)) {
          chunks.push(piece);
        }
      }
      continue;
    }
    // info 纯文本单元预切分（超限单元先按结构切为片段）
    const unitPieces = unit.text.length > maxLength
      ? splitPlainText(unit.text, maxLength)
      : [unit.text];
    for (const piece of unitPieces) {
      // info 合并后长度预览（含片段间换行）
      const mergedLength = pendingLength + (pendingParts.length > 0 ? 1 : 0) + piece.length;
      if (mergedLength > maxLength) {
        flushPending();
      }
      pendingParts.push(piece);
      pendingLength += (pendingLength > 0 ? 1 : 0) + piece.length;
    }
  }
  flushPending();
  return chunks;
}
