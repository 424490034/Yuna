/**
 * 编辑器组空态判定：判定渲染数据源（组网格）是否已无任何编辑器。
 * 刻意不读 tab 池长度——池是组之外的记录，残留时不应遮挡空态引导页。
 */
import type { EditorGroupModel } from '../../../../../agent-chat/src/hooks/useEditorGroups';

/** 所有组均无编辑器时返回 true（无组同样视为空） */
export function isEditorGroupsAllEmpty(groups: readonly EditorGroupModel[]): boolean {
  return groups.every((g) => g.tabIds.length === 0);
}
