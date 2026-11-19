/**
 * lspWorkspaceEditTransaction — 工作区编辑的回滚记录。
 *
 * 落盘按服务器下发顺序执行，任一步失败时按相反顺序撤销已完成的写操作，
 * 保证服务器收到的 applied=false 对应磁盘未被部分修改。
 */

/** 单个撤销动作 */
export type LspUndoAction = () => void;

/** 工作区编辑事务：记录撤销动作并在失败时逆序回滚 */
export class LspWorkspaceEditTransaction {
	/** 已记录的撤销动作 */
	private readonly actions: LspUndoAction[] = [];

	/** 记录一个撤销动作（按完成顺序追加） */
	record(action: LspUndoAction): void {
		this.actions.push(action);
	}

	/** 逆序执行全部撤销动作；单个动作失败不阻断其余恢复 */
	rollback(): void {
		for (let index = this.actions.length - 1; index >= 0; index -= 1) {
			try {
				this.actions[index]!();
			} catch {
				// info 单项恢复失败时继续回滚其余条目，尽可能恢复原状
			}
		}
		this.actions.length = 0;
	}
}
