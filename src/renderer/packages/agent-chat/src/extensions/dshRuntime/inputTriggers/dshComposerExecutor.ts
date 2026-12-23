/** 把 DSH 触发结果落到 IDE 富文本 Composer 的同步编辑执行器。 */
import type { FileChipDomHandlers } from '../../../utils/composerRichDom';
import {
  createDshCommandChipElement,
  createDshReferenceChipElement,
  domPlainPrefixForAt,
  readSegmentsFromRoot,
  replaceComposerTextRangeWithNode,
  replaceComposerTextRangeWithText,
} from '../../../utils/composerRichDom';
import { newSegmentId, type ComposerSegment } from '../../../utils/composerSegments';
import type { DshInputTriggerExecutor, DshTriggerEditResult } from './dshInputTriggerExecution';
import type { CommandClaim, ReferenceInsert, TokenSpan } from './dshInputTriggerTypes';

/** 执行器只读取当前 Composer，不持有旧 generation 的 DOM。 */
export interface DshComposerExecutorDeps {
  readonly getRoot: () => HTMLElement | null;
  readonly getRevision: () => number;
  readonly setSegments: (segments: ComposerSegment[]) => void;
  readonly registerClaim: (segmentId: string, claim: CommandClaim) => void;
  readonly onDshReferenceOpen?: FileChipDomHandlers['onDshReferenceOpen'];
}

/** 生成当前 Composer 的普通文本草稿；DSH chip 对偏移是原子的。 */
export function readDshComposerDraft(root: HTMLElement | null): { draft: string; caret: number } {
  if (root === null) return { draft: '', caret: 0 };
  const draft = domPlainPrefixForAt(root);
  const selection = window.getSelection();
  if (!selection?.anchorNode || !root.contains(selection.anchorNode)) return { draft, caret: draft.length };
  const before = document.createRange();
  before.setStart(root, 0);
  before.setEnd(selection.anchorNode, selection.anchorOffset);
  const holder = document.createElement('div');
  holder.appendChild(before.cloneContents());
  return { draft, caret: domPlainPrefixForAt(holder).length };
}

/** 创建可替换 Composer 实例的轻量执行器；revision CAS 保护异步选择结果。 */
export function createDshComposerExecutor(deps: DshComposerExecutorDeps): DshInputTriggerExecutor {
  const ensureRevision = (span: TokenSpan): HTMLElement | DshTriggerEditResult => {
    const root = deps.getRoot();
    if (root === null) return { kind: 'rejected', reason: '当前 Composer 尚未挂载' };
    if (span.draftRev !== deps.getRevision()) return { kind: 'rejected', reason: '草稿已变化，忽略过期选择结果' };
    return root;
  };
  const handlers = (): FileChipDomHandlers => ({
    onPreview: () => {},
    onStructureChange: () => {
      const root = deps.getRoot();
      if (root !== null) deps.setSegments(readSegmentsFromRoot(root));
    },
    onDshReferenceOpen: deps.onDshReferenceOpen,
  });
  const applied = (changed: boolean): DshTriggerEditResult => changed
    ? { kind: 'applied' }
    : { kind: 'rejected', reason: '触发区间无法映射到当前 Composer DOM' };

  return {
    beginCommand(claim, span) {
      const root = ensureRevision(span);
      if ('kind' in root) return root;
      // 官方命令只能占 leading 席位；前导空白随命令 token 一并消费。
      if (domPlainPrefixForAt(root).slice(0, span.start).trim() !== '') {
        return { kind: 'rejected', reason: 'DSH 命令只能位于 Composer 开头' };
      }
      const segmentId = newSegmentId();
      deps.registerClaim(segmentId, claim);
      return applied(replaceComposerTextRangeWithNode(
        root, 0, span.end, createDshCommandChipElement(segmentId, claim.name, claim.token), handlers(),
      ));
    },
    insertReference(reference: ReferenceInsert, span) {
      const root = ensureRevision(span);
      if ('kind' in root) return root;
      const segmentId = newSegmentId();
      return applied(replaceComposerTextRangeWithNode(
        root, span.start, span.end, createDshReferenceChipElement(segmentId, reference, handlers()), handlers(),
      ));
    },
    insertText(text, span, continueEditing) {
      const root = ensureRevision(span);
      if ('kind' in root) return root;
      // continueEditing 是官方契约的乘客字段；编辑后的 DOM 回读会自然重开未完成 token。
      void continueEditing;
      return applied(replaceComposerTextRangeWithText(root, span.start, span.end, text, handlers()));
    },
  };
}
