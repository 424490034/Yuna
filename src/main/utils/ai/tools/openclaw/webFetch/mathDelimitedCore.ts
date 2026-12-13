/**
 * 定界 TeX 源码扫描：识别 \(...\)、\[...\]、$$...$$、$...$，保留货币与未闭合分隔符
 */

/** 恢复出的公式源码 */
export interface TeXFormula {
  /** 原始 TeX 源码 */
  tex: string;
  /** 是否为独立展示公式 */
  display: boolean;
}

/** 定位文本中下一个可能的分隔符（反斜杠或美元符） */
function nextDelimiter(text: string, from: number): number {
  const backslash = text.indexOf('\\', from);
  const dollar = text.indexOf('$', from);
  if (backslash < 0) {
    return dollar;
  }
  if (dollar < 0) {
    return backslash;
  }
  return Math.min(backslash, dollar);
}

/** 扫描文本中第一段定界公式；货币与未闭合分隔符保留为正文 */
export function scanDelimited(
  text: string,
): { start: number; tex: string; end: number; display: boolean } | null {
  let offset = 0;
  let unfinished = 0;
  while (offset < text.length) {
    const start = nextDelimiter(text, offset);
    if (start < 0) {
      return null;
    }
    const two = text.slice(start, start + 2);
    let opener = 0;
    let closer = '';
    let display = false;
    let kind = 0;
    if (two === '\\(') {
      opener = 2;
      closer = '\\)';
      kind = 1;
    } else if (two === '\\[') {
      opener = 2;
      closer = '\\]';
      display = true;
      kind = 2;
    } else if (two === '$$') {
      opener = 2;
      closer = '$$';
      display = true;
      kind = 4;
    } else if (text[start] === '$') {
      opener = 1;
      closer = '$';
      kind = 8;
    } else {
      // 反斜杠转义下一个分隔符字符
      const next = text[start + 1];
      offset = start + 1 + (next === '\\' || next === '$' ? 1 : 0);
      continue;
    }
    const body = start + opener;
    offset = body;
    if ((unfinished & kind) !== 0 || (opener === 1 && /\s/.test(text[body] ?? ''))) {
      continue;
    }
    let searchFrom = body;
    let closed = false;
    for (;;) {
      const at = text.indexOf(closer, searchFrom);
      if (at < 0) {
        break;
      }
      let backslashes = 0;
      for (let k = at - 1; k >= body && text[k] === '\\'; k -= 1) {
        backslashes += 1;
      }
      if (backslashes % 2 === 1) {
        searchFrom = at + 1;
        continue;
      }
      closed = true;
      const after = at + closer.length;
      const rawBody = text.slice(body, at);
      const tex = rawBody.trim();
      if (opener === 1) {
        const endsSpace = /\s$/.test(rawBody);
        const afterDigit = /[0-9]/.test(text[after] ?? '');
        const startsDigit = /^[0-9]/.test(tex);
        const hasOperator = /[\\^_={+*/<>]/.test(tex);
        if (endsSpace || afterDigit || (startsDigit && !hasOperator)) {
          break;
        }
      }
      if (tex.length > 0) {
        return { start, tex, end: after, display };
      }
      break;
    }
    if (!closed) {
      unfinished |= kind;
    }
  }
  return null;
}

/** 当整段源码恰被一对分隔符包裹时剥离外层 */
function unwrapWholly(raw: string): { tex: string; display: boolean } {
  const trimmed = raw.trim();
  const scan = scanDelimited(trimmed);
  if (scan && scan.start === 0 && scan.end === trimmed.length) {
    return { tex: scan.tex, display: scan.display };
  }
  return { tex: trimmed, display: false };
}

/** 规范化公式源码并合并展示标记 */
export function formulaFromSource(raw: string, display: boolean): TeXFormula | null {
  if (!raw.trim()) {
    return null;
  }
  const unwrapped = unwrapWholly(raw);
  if (!unwrapped.tex) {
    return null;
  }
  return { tex: unwrapped.tex, display: display || unwrapped.display };
}
