// info QQ 超长出站消息切分纯核心：默认 4000 字，代码块/表格感知切分（无 IO）

// info 默认分段长度上限（与 QQ 能力声明保持一致）
export const QQ_SPLIT_LIMIT = 4000;

// info 判断某行是否属于 markdown 表格行
function isTableRow(line: string): boolean {
  return line.trimStart().startsWith('|');
}

// info 判断某行是否为代码块围栏
function isFenceLine(line: string): boolean {
  return line.trimStart().startsWith('```');
}

// info 结构单元类型：代码块整体、连续表格块、普通文本
type UnitKind = 'code' | 'table' | 'plain';

// info 顶层结构单元
interface TextUnit {
  // info 单元文本
  text: string;
  // info 单元类型
  kind: UnitKind;
}

// info 按代码块围栏与表格行将文本分解为顶层单元序列
function splitTopLevelUnits(text: string): TextUnit[] {
  // info 按行拆分结果
  const lines = text.split('\n');
  // info 单元序列
  const units: TextUnit[] = [];
  // info 当前普通/表格行缓冲
  let buffer: string[] = [];
  // info 当前缓冲的单元类型（null 表示无缓冲）
  let bufferKind: UnitKind | null = null;
  // info 进行中的代码块行缓冲（null 表示当前不在代码块内）
  let codeLines: string[] | null = null;

  // info 落盘当前非代码缓冲
  const flushBuffer = (): void => {
    if (buffer.length > 0 && bufferKind !== null) {
      units.push({ text: buffer.join('\n'), kind: bufferKind });
    }
    buffer = [];
    bufferKind = null;
  };

  for (const line of lines) {
    if (codeLines !== null) {
      codeLines.push(line);
      if (isFenceLine(line)) {
        units.push({ text: codeLines.join('\n'), kind: 'code' });
        codeLines = null;
      }
      continue;
    }
    if (isFenceLine(line)) {
      flushBuffer();
      codeLines = [line];
      continue;
    }
    // info 表格行与普通行分别连续聚合，避免跨类型合并
    const lineKind: UnitKind = isTableRow(line) ? 'table' : 'plain';
    if (bufferKind !== lineKind) {
      flushBuffer();
      bufferKind = lineKind;
    }
    buffer.push(line);
  }
  if (codeLines !== null) {
    // info 未闭合代码块：整体作为代码单元
    units.push({ text: codeLines.join('\n'), kind: 'code' });
  } else {
    flushBuffer();
  }
  return units;
}

// info 硬切文本：按上限切分，避免从代理对中间截断
function hardSplit(text: string, maxLength: number): string[] {
  // info 硬切结果
  const pieces: string[] = [];
  // info 当前切片起点
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + maxLength, text.length);
    if (end < text.length) {
      // info 切点落在低代理项上时后退一位，避免拆散代理对
      const code = text.charCodeAt(end);
      if ((code & 0xfc00) === 0xdc00) {
        end -= 1;
      }
    }
    if (end <= start) {
      // info 防御：切点无进展时至少前进一个字符
      end = Math.min(start + 1, text.length);
    }
    pieces.push(text.slice(start, end));
    start = end;
  }
  return pieces;
}

// info 将一组行按上限聚合为分段，超长单行内部硬切，行边界优先
function splitLineGroup(lines: string[], maxLength: number): string[] {
  // info 分段结果
  const pieces: string[] = [];
  // info 当前聚合中的多行片段
  let current = '';
  for (const line of lines) {
    if (line.length > maxLength) {
      // info 先落盘已聚合内容，再对该超长行做无换行硬切
      if (current) {
        pieces.push(current);
        current = '';
      }
      for (const part of hardSplit(line, maxLength)) {
        pieces.push(part);
      }
      continue;
    }
    // info 尝试把当前行并入已有片段
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length > maxLength) {
      if (current) {
        pieces.push(current);
      }
      current = line;
    } else {
      current = candidate;
    }
  }
  if (current) {
    pieces.push(current);
  }
  return pieces;
}

// info 按上限切分出站文本：代码块独立成段，表格按行切分，硬切兜底
export function splitQqMessage(text: string, maxLength: number = QQ_SPLIT_LIMIT): string[] {
  // info 去除首尾空白后的文本
  const trimmed = text.trim();
  if (!trimmed) {
    return [];
  }
  if (trimmed.length <= maxLength) {
    return [trimmed];
  }

  // info 顶层结构单元序列
  const units = splitTopLevelUnits(trimmed);
  // info 最终分段结果
  const chunks: string[] = [];
  // info 待合并的非代码片段
  let pending: string[] = [];

  // info 将待合并片段落盘为一个分段
  const flushPending = (): void => {
    if (pending.length > 0) {
      chunks.push(pending.join('\n'));
      pending = [];
    }
  };

  for (const unit of units) {
    if (unit.kind === 'code') {
      // info 代码块边界：先落盘已积累文本
      flushPending();
      if (unit.text.length <= maxLength) {
        // info 代码块整体不超上限：独立成段，保证整块不被切断
        chunks.push(unit.text);
      } else {
        // info 代码块本身超上限：只能内部硬切
        for (const piece of hardSplit(unit.text, maxLength)) {
          chunks.push(piece);
        }
      }
      continue;
    }
    // info 普通/表格单元按行切分，表格行始终完整
    const unitPieces = splitLineGroup(unit.text.split('\n'), maxLength);
    for (const piece of unitPieces) {
      // info 合并后的长度预览（含片段间换行）
      const pendingLength = pending.length > 0 ? pending.join('\n').length + 1 : 0;
      if (pendingLength + piece.length > maxLength) {
        flushPending();
      }
      pending.push(piece);
    }
  }
  flushPending();
  return chunks.filter((chunk) => chunk.length > 0);
}
