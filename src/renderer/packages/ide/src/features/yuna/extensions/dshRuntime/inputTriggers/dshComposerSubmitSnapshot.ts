/** Composer 提交快照的不可变数据与代际身份校验。 */
import type { ComposerSegment } from '../../../utils/composerSegments';
import type { DshSessionBinding } from '../sessions/dshSessionScopeTypes';
import type { DshInputTriggerController } from './dshInputTriggerController';
import type { DshAttachmentSegment } from './dshAttachmentUpload';

/** 一次提交绑定的精确 retained generation。 */
export interface DshSubmitGeneration {
  readonly sessionId: string;
  readonly binding: DshSessionBinding;
  readonly scope: DshSessionBinding['ctx'];
  readonly controller: DshInputTriggerController;
}

/** 复制片段，防止草稿数组或图片元数据在异步提交期间被原地修改。 */
export function cloneComposerSegments(
  segments: readonly ComposerSegment[],
): ComposerSegment[] {
  return segments.map((segment): ComposerSegment => {
    if (segment.kind !== 'file' || segment.imageMeta === undefined) {
      return { ...segment };
    }
    return { ...segment, imageMeta: { ...segment.imageMeta } };
  });
}

/** 以对象身份校验会话、generation、scope 与 controller 没有在调用间漂移。 */
export function sameDshSubmitGeneration(
  left: DshSubmitGeneration,
  right: DshSubmitGeneration,
): boolean {
  return left.sessionId === right.sessionId
    && left.binding === right.binding
    && left.binding.sessionId === left.sessionId
    && left.binding.ctx === left.scope
    && left.scope === right.scope
    && left.controller === right.controller;
}

/** 冻结附件输入；调用方只能读取这一份副本。 */
export function freezeDshAttachmentSegments(
  segments: readonly DshAttachmentSegment[],
): readonly DshAttachmentSegment[] {
  return Object.freeze(segments.map(segment => Object.freeze({ ...segment })));
}
