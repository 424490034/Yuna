/**
 * useExplorerMutations — 资源管理器写操作集工厂（保持既有签名与返回结构）。
 * 具体实现按域拆分在 explorer/mutations/ 下，本文件仅做上下文组装与导出。
 */

import { createExplorerMutationContext } from '../explorer/mutations/explorerMutationContext';
import { createExplorerCreateRename } from '../explorer/mutations/useExplorerCreateRename';
import { createExplorerDelete } from '../explorer/mutations/useExplorerDelete';
import { createExplorerImport } from '../explorer/mutations/useExplorerImport';
import { createExplorerPasteMove } from '../explorer/mutations/useExplorerPasteMove';
import type {
	CreateExplorerMutationsParams,
	ExplorerMutations,
} from '../explorer/mutations/explorerMutationTypes';

export type {
	CreateExplorerMutationsParams,
	ExplorerMutations,
} from '../explorer/mutations/explorerMutationTypes';

/**
 * 资源管理器写操作集工厂（纯函数，无 hooks——主树 useMemo 包裹复用，参考树直接调用）。
 *
 * 按本树 rootKey 泛化：主树（MAIN_ROOT_KEY）与参考树共用同一实现；
 * 标签同步仅作用于本根的 tab（tab.rootKey 匹配），重命名/移动/删除后保持编辑器状态一致。
 */
export function createExplorerMutations(params: CreateExplorerMutationsParams): ExplorerMutations {
	const ctx = createExplorerMutationContext(params);
	const { createEntry, rename } = createExplorerCreateRename(ctx);
	const { pasteEntries, moveEntries } = createExplorerPasteMove(ctx);
	const { importEntries } = createExplorerImport(ctx);
	const { trashEntries, trashEntriesDetailed, deletePermanentEntries, deletePermanentDetailed } =
		createExplorerDelete(ctx);

	return {
		createEntry,
		importEntries,
		moveEntries,
		rename,
		pasteEntries,
		trashEntries,
		trashEntriesDetailed,
		deletePermanentEntries,
		deletePermanentDetailed,
		joinAbs: ctx.joinAbs,
		isReadonlyRel: ctx.isReadonlyRel,
	};
}
