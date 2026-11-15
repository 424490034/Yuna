/**
 * 参考根分支列表：加载/空态与当前分支标记。
 */

/** 参考根分支列表属性 */
export interface ScmRefBranchListProps {
	/** 是否加载中 */
	loading: boolean;
	/** 分支集合 */
	branches: readonly string[];
	/** 当前分支 */
	current: string;
	/** 加载中文案 */
	loadingLabel: string;
	/** 选择分支 */
	onSelect(name: string): void;
}

/** 参考根分支列表 */
export function ScmRefBranchList({ loading, branches, current, loadingLabel, onSelect }: ScmRefBranchListProps) {
	return (
		<div className="ref-scm-branch-list">
			{loading ? (
				<div className="ref-scm-branch-item is-empty">{loadingLabel}</div>
			) : branches.length === 0 ? (
				<div className="ref-scm-branch-item is-empty">—</div>
			) : (
				branches.map((name) => (
					<button
						key={name}
						type="button"
						className={`ref-scm-branch-item ${name === current ? 'is-current' : ''}`}
						onClick={() => onSelect(name)}
					>
						{name === current ? '✓ ' : ''}
						{name}
					</button>
				))
			)}
		</div>
	);
}
