/** DSH Composer 提交所需的纯投影与序列化辅助。 */
import { newSegmentId, segmentsToWireText, type ComposerSegment } from '../../../utils/composerSegments';

/** 提交时可交给 source codec 的最小引用序列化口。 */
export interface DshReferenceSerializer {
  serializeReference(source: string, ref: string, signal: AbortSignal): Promise<string>;
}

/** 文档开头唯一命令 chip 的投影。 */
export type DshCommandSegment = Extract<ComposerSegment, { kind: 'dsh_command' }>;

/** 只把首个非空白节点为命令 chip 的文档视为 claimed，与官方 leading 席位一致。 */
export function dshComposerGuard(segments: readonly ComposerSegment[]): 'plain' | 'claimed' {
  for (const segment of segments) {
    if (segment.kind === 'text' && segment.text.trim() === '') continue;
    return segment.kind === 'dsh_command' ? 'claimed' : 'plain';
  }
  return 'plain';
}

/** 找回 leading command chip；位于正文中间的 chip 不授予命令提交权。 */
export function leadingDshCommand(segments: readonly ComposerSegment[]): DshCommandSegment | undefined {
  for (const segment of segments) {
    if (segment.kind === 'text' && segment.text.trim() === '') continue;
    return segment.kind === 'dsh_command' ? segment : undefined;
  }
  return undefined;
}

/** 与官方 argsAfter 一致：完整命令 token 被消费，其后只去掉一个空白。 */
export function dshCommandArgs(draft: string, token: string): string {
  const input = draft.trimStart();
  if (input.startsWith(token)) return input.slice(token.length);
  const base = token.trimEnd();
  if (!input.startsWith(base)) return '';
  const rest = input.slice(base.length);
  return /^\s/u.test(rest) ? rest.slice(1) : rest;
}

/** 判断草稿是否含必须经 DSH codec/claim 处理的不可降级结构。 */
export function hasDshStructuredSegments(segments: readonly ComposerSegment[]): boolean {
  return segments.some(segment => segment.kind === 'dsh_reference' || segment.kind === 'dsh_command');
}

/** 把 Composer 片段还原为最终模型文本；结构化引用失败时拒绝降级为展示文本。 */
export async function serializeDshComposerSegments(
  segments: readonly ComposerSegment[],
  serializer: DshReferenceSerializer,
  signal: AbortSignal,
): Promise<ComposerSegment[]> {
  let text = '';
  let pendingText = '';
  const flushText = (): void => {
    if (pendingText.length === 0) return;
    text += segmentsToWireText([{ id: 'dsh-submit-text', kind: 'text', text: pendingText }]);
    pendingText = '';
  };
  for (const segment of segments) {
    if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('DSH submit aborted');
    if (segment.kind === 'text') {
      pendingText += segment.text;
      continue;
    }
    flushText();
    if (segment.kind === 'dsh_reference') {
      text += await serializer.serializeReference(segment.source, segment.ref, signal);
    } else if (segment.kind === 'dsh_command') {
      text += segment.token;
    } else {
      text += segmentsToWireText([segment]);
    }
  }
  flushText();
  return text.length === 0 ? [] : [{ id: newSegmentId(), kind: 'text', text }];
}


/** 当前片段在 wire 文本中的实体范围与相邻片段间的自动分隔。 */
interface DshWireSpan {
  readonly segment: ComposerSegment;
  readonly body: string;
  readonly glue: string;
}

/** 显式展开每个片段和边界 glue，避免用相邻字符串切片猜测分隔符。 */
function buildDshWireSpans(segments: readonly ComposerSegment[]): DshWireSpan[] {
  return segments.map((segment, index) => {
    const body = segmentsToWireText([segment]);
    const next = segments[index + 1];
    const combined = next === undefined ? body : segmentsToWireText([segment, next]);
    const nextBody = next === undefined ? '' : segmentsToWireText([next]);
    return { segment, body, glue: combined.slice(body.length, combined.length - nextBody.length) };
  });
}

/** 在片段游标处生成未提交后缀；非文本 chip 的 wire 边界不能被切坏。 */
function suffixOfDshWireSpans(
  spans: readonly DshWireSpan[],
  prefixLength: number,
  original: readonly ComposerSegment[],
): ComposerSegment[] {
  let remaining = prefixLength;
  for (let index = 0; index < spans.length; index += 1) {
    const span = spans[index]!;
    if (remaining < span.body.length) {
      // 快照游标落在非文本 chip 内部意味着结构边界已损坏，保留整份草稿最安全。
      if (span.segment.kind !== 'text') return original as ComposerSegment[];
      const tail = span.segment.text.slice(remaining);
      const output: ComposerSegment[] = tail.length === 0 ? [] : [{ id: newSegmentId(), kind: 'text', text: tail }];
      output.push(...original.slice(index + 1));
      return output;
    }
    remaining -= span.body.length;
    if (remaining < span.glue.length) {
      const glueTail = span.glue.slice(remaining);
      const next = original[index + 1];
      if (next?.kind === 'text') {
        return [
          ...(glueTail.length === 0 ? [] : [{
            id: newSegmentId(), kind: 'text' as const, text: `${glueTail}${next.text}`,
          }]),
          ...original.slice(index + 2),
        ];
      }
      const output: ComposerSegment[] = glueTail.length === 0 ? [] : [{ id: newSegmentId(), kind: 'text', text: glueTail }];
      output.push(...next === undefined ? [] : [next]);
      output.push(...original.slice(index + 2));
      return output;
    }
    remaining -= span.glue.length;
  }
  return remaining === 0 ? [] : [...original];
}

/** 在当前片段中清掉已提交的前缀；仅当当前文本以当时快照开头时保留后来的后缀。 */
export function retainDshCommandSuffix(
  current: readonly ComposerSegment[],
  snapshot: readonly ComposerSegment[],
): ComposerSegment[] {
  const currentText = segmentsToWireText([...current]);
  const snapshotText = segmentsToWireText([...snapshot]);
  if (currentText === snapshotText || !currentText.startsWith(snapshotText)) return [];
  return suffixOfDshWireSpans(buildDshWireSpans(current), snapshotText.length, current);
}
