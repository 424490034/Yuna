/**
 * SCM 标题动作克隆流程：承载克隆仓库弹窗（菜单入口 → 表单 → git:clone 执行）。
 */

import { ScmCloneModal } from './ScmCloneModal';
import type { ScmCloneResult } from './useScmClone';

/** 克隆流程入参 */
export interface ScmCloneFlowProps {
	/** 克隆 hook 状态 */
	clone: ScmCloneResult;
	/** 动作进行中 */
	busy: boolean;
}

/** 克隆流程（仅组装弹窗，逻辑在 hook） */
export function ScmCloneFlow({ clone, busy }: ScmCloneFlowProps) {
	return (
		<ScmCloneModal
			open={clone.cloneOpen}
			busy={busy}
			onCancel={clone.closeClone}
			onPickDirectory={clone.pickDirectory}
			onSubmit={clone.submitClone}
		/>
	);
}
