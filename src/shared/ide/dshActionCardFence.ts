/** DSH action-card 围栏解析：按官方 Markdown 围栏规则读取卡片提议。 */

export interface DshActionCardProposalFields {
  readonly action: string;
  readonly title: string;
  readonly brief: string;
  readonly details: Record<string, unknown>;
}

const ACTION_CARD_FENCE = 'action-card';
const OPENING = /^( {0,3})((?:[-+*]|\d{1,9}[.)]) {1,4})?(`{3,}|~{3,})(.*)$/u;

interface OpenFence {
  readonly closing: RegExp;
  readonly outdent: RegExp;
  readonly content: string[] | undefined;
}

/** 只取 info string 第一个词并转小写，和 Chat Markdown 的围栏分发规则一致。 */
function languageOf(info: string): string {
  return info.trim().replace(/[^\w-][\s\S]*$/u, '').toLowerCase();
}

/** 识别一行是否开启围栏，并为同类字符建立官方闭合规则。 */
function opened(line: string): OpenFence | undefined {
  const opening = OPENING.exec(line);
  if (opening === null) return undefined;
  const indent = String(opening[1]);
  const item: string | undefined = opening[2];
  const marker = String(opening[3]);
  const info = String(opening[4]);
  if (marker.startsWith('`') && info.includes('`')) return undefined;
  const width = indent.length + (item?.length ?? 0);
  const closingIndent = (item === undefined ? 0 : width) + 3;
  return {
    closing: new RegExp(`^ {0,${String(closingIndent)}}${marker.charAt(0)}{${String(marker.length)},}[ \t]*$`, 'u'),
    outdent: new RegExp(`^ {0,${String(width)}}`, 'u'),
    content: languageOf(info) === ACTION_CARD_FENCE ? [] : undefined,
  };
}

/** 按文本顺序返回所有顶层 action-card 围栏内容。 */
export function extractDshActionCardFences(text: string): string[] {
  const found: string[] = [];
  let fence: OpenFence | undefined;
  for (const line of text.split(/\r?\n/u)) {
    if (fence === undefined) {
      fence = opened(line);
    } else if (fence.closing.test(line)) {
      if (fence.content !== undefined) found.push(fence.content.join('\n'));
      fence = undefined;
    } else {
      fence.content?.push(line.replace(fence.outdent, ''));
    }
  }
  if (fence?.content !== undefined) found.push(fence.content.join('\n'));
  return found;
}

/** 解析官方 cardFieldsSchema 对应的四字段；保留 action，标题和简介按 schema trim。 */
export function parseDshActionCardFields(json: string): DshActionCardProposalFields | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  const action = typeof record.action === 'string' && record.action.length > 0 ? record.action : undefined;
  const title = typeof record.title === 'string' ? record.title.trim() : '';
  const brief = typeof record.brief === 'string' ? record.brief.trim() : '';
  const details = record.details && typeof record.details === 'object' && !Array.isArray(record.details)
    ? record.details as Record<string, unknown>
    : undefined;
  if (!action || !title || !brief || !details) return undefined;
  return { action, title, brief, details };
}

/** 从助手消息文本中取第一张有效卡片提议。 */
export function firstDshActionCardProposal(text: string): DshActionCardProposalFields | undefined {
  for (const fence of extractDshActionCardFences(text)) {
    const fields = parseDshActionCardFields(fence);
    if (fields) return fields;
  }
  return undefined;
}
