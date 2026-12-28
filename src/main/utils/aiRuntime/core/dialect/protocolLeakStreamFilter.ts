/**
 * 模型协议泄漏流式过滤器：
 * - 剥离正文中的 DeepSeek DSML 调用块（`<｜DSML｜calls> … </｜DSML｜calls>` 等）与句首控制标记；
 * - 跨增量缓存残缺标记，避免标记被拆到多个 delta 时前半段上屏；
 * - 未闭合的泄漏块在流结束时整段丢弃，不做回吐。
 * 仅用于模型正文，不处理思考文本与工具参数。
 */

/** 泄漏类型：DSML 调用块 / 句首等控制标记 */
export type ProtocolLeakKind = 'dsml-block' | 'control-token';

/** 泄漏过滤选项 */
export interface ProtocolLeakFilterOptions {
  /** 检测到泄漏时回调（供上层继续执行泄漏纠正或续跑判定） */
  onLeak?: (kind: ProtocolLeakKind) => void;
}

/** 流式过滤器接口 */
export interface ProtocolLeakFilter {
  /** 追加增量文本，返回可安全展示的文本 */
  push(chunk: string): string;
  /** 冲刷尾部缓存并返回剩余可见文本 */
  flush(): string;
}

/** DSML 词法：`<｜DSML｜kind ...>` 或 `</｜DSML｜kind>`（兼容半角竖线与任意空白） */
const DSML_HEAD = /^<\s*(\/?)\s*[|｜]\s*DSML\s*[|｜]\s*([A-Za-z_][A-Za-z0-9_-]*)/i;

/** 控制标记词法：<｜begin_of_sentence｜> / <｜end_of_sentence｜> / <｜endoftext｜> / <｜eos｜> / <｜bos｜> */
const CONTROL_TOKEN =
  /^<\s*\/?\s*[|｜]\s*(?:(?:begin|end)\s*[_▁\s]*of\s*[_▁\s]*sentence|end\s*[_▁\s]*of\s*[_▁\s]*text|endoftext|eos|bos)\s*[|｜]\s*>$/i;

/** 完整泄漏标记起始判定（用于 flush 时丢弃未闭合的泄漏尾部） */
const LEAK_MARKER_START = /^<\s*\/?\s*[|｜]/;

/** 可能尚未收全的标记前缀（`<`、`<｜`、`<｜DSM` 等），流结束时整段丢弃 */
function isPossibleMarkerPrefix(text: string): boolean {
  if (!text.startsWith('<')) {
    return false;
  }
  let rest = text.slice(1).replace(/^\s+/, '');
  if (rest.startsWith('/')) {
    rest = rest.slice(1).replace(/^\s+/, '');
  }
  if (rest.length === 0) {
    return true;
  }
  if (rest[0] !== '|' && rest[0] !== '｜') {
    return false;
  }
  rest = rest.slice(1);
  return /^[A-Za-z0-9_\-\s|｜]*$/.test(rest);
}

/** 转义正则字面量，避免协议 kind 中的特殊字符影响闭合标记匹配 */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 创建流式协议泄漏过滤器 */
export function createProtocolLeakFilter(
  options: ProtocolLeakFilterOptions = {},
): ProtocolLeakFilter {
  // 待处理缓冲（跨增量拼接）
  let buffer = '';
  // 当前处于丢弃态的 DSML 结构名；null 表示可见态
  let dropKind: string | null = null;
  // 丢块期间保留的尾部窗口（足够容纳闭合标记）
  const DROP_TAIL_LIMIT = 256;

  // 通知上层检出泄漏
  const notifyLeak = (kind: ProtocolLeakKind): void => {
    try {
      options.onLeak?.(kind);
    } catch {
      // 观测回调异常不得影响正文流
    }
  };

  return {
    push(chunk: string): string {
      buffer += chunk;
      let out = '';
      // 循环处理缓冲，直到无法继续安全判定
      for (;;) {
        if (dropKind !== null) {
          // 丢弃态：寻找与起始结构同名的闭合标记
          const closeRe = new RegExp(
            `<\\s*\\/\\s*[|｜]\\s*DSML\\s*[|｜]\\s*${escapeRegExp(dropKind)}\\b[^>]*>`,
            'i',
          );
          const matched = closeRe.exec(buffer);
          if (!matched) {
            // 只保留可能组成闭合标记的尾部窗口
            if (buffer.length > DROP_TAIL_LIMIT) {
              buffer = buffer.slice(-DROP_TAIL_LIMIT);
            }
            break;
          }
          buffer = buffer.slice(matched.index + matched[0].length);
          dropKind = null;
          notifyLeak('dsml-block');
          continue;
        }
        // 可见态：定位下一个可能的标记起点
        const lt = buffer.indexOf('<');
        if (lt < 0) {
          out += buffer;
          buffer = '';
          break;
        }
        const rest = buffer.slice(lt);
        const gt = rest.indexOf('>');
        if (gt < 0) {
          if (isPossibleMarkerPrefix(rest)) {
            // 残缺标记：先保留，等后续增量拼全或流结束丢弃
            out += buffer.slice(0, lt);
            buffer = rest;
            break;
          }
          // 普通 `<`（如比较运算），原样保留并继续扫描
          out += buffer.slice(0, lt + 1);
          buffer = rest.slice(1);
          continue;
        }
        const token = rest.slice(0, gt + 1);
        const dsml = DSML_HEAD.exec(token);
        if (dsml) {
          out += buffer.slice(0, lt);
          const closing = dsml[1] === '/';
          const kind = dsml[2].toLowerCase();
          buffer = rest.slice(token.length);
          if (closing) {
            // 可见态遇到孤立闭合标签：直接丢弃
            notifyLeak('dsml-block');
            continue;
          }
          // 起始标签：进入丢弃态直到同名闭合标签
          dropKind = kind;
          notifyLeak('dsml-block');
          continue;
        }
        if (CONTROL_TOKEN.test(token)) {
          out += buffer.slice(0, lt);
          buffer = rest.slice(token.length);
          notifyLeak('control-token');
          continue;
        }
        // 形似但非协议标记（如 HTML 标签）：`<` 作为普通文本保留
        out += buffer.slice(0, lt + 1);
        buffer = rest.slice(1);
      }
      return out;
    },

    flush(): string {
      const rest = buffer;
      buffer = '';
      if (dropKind !== null) {
        // 未闭合的 DSML 块：整段丢弃，不回吐残余
        dropKind = null;
        return '';
      }
      if (LEAK_MARKER_START.test(rest)) {
        // 残缺控制标记/泄漏前缀：丢弃，避免协议碎片上屏
        notifyLeak('control-token');
        return '';
      }
      return rest;
    },
  };
}

/** 一次性剥离完整文本中的协议泄漏（用于历史文本或非流式路径） */
export function stripProtocolLeaks(text: string, options: ProtocolLeakFilterOptions = {}): string {
  const filter = createProtocolLeakFilter(options);
  return filter.push(text) + filter.flush();
}
