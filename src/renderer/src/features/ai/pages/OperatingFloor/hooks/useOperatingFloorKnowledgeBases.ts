// info OperatingFloor 知识库受控选择：选择状态常驻宿主，跨轮发送不丢失已选 id
import { useComposerKnowledgeBases } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import type { UseComposerKnowledgeBasesResult } from '../../../../../../packages/ide/src/features/yuna/panelEntry';

/** OperatingFloor 知识库选择对象（直接作为面板浮层的受控知识库入参） */
export type OperatingFloorKnowledgeBasesControl = UseComposerKnowledgeBasesResult;

/**
 * OperatingFloor 知识库选择 Hook
 * 菜单展开时刷新列表；已选 id 由 Hook 常驻状态持有，发送后下一轮仍可复用。
 * @param plusMenuOpen + 菜单展开态
 */
export function useOperatingFloorKnowledgeBases(
	plusMenuOpen: boolean,
): OperatingFloorKnowledgeBasesControl {
	return useComposerKnowledgeBases(plusMenuOpen);
}
