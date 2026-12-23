import { memo } from 'react';
import { FileTypeIcon } from '../common/fileTypeIcons';

/** 右侧文件树行：类型图标 + 文件名 + 灰色目录 + 增删徽标 + 复选框 */
export const AgentAiChangesFileTree = memo(function AgentAiChangesFileTree({
	paths,
	additionsByPath,
	deletionsByPath,
	selectedPaths,
	filterText,
	onFilterTextChange,
	onTogglePath,
	onSelectPath,
	filterPlaceholder,
}: {
	/** 该轮全部文件相对路径 */
	paths: string[];
	/** 路径 → 新增行数 */
	additionsByPath: Map<string, number>;
	/** 路径 → 删除行数 */
	deletionsByPath: Map<string, number>;
	/** 已勾选路径集合（受控） */
	selectedPaths: ReadonlySet<string>;
	/** 筛选文本（受控） */
	filterText: string;
	/** 筛选文本变更 */
	onFilterTextChange: (text: string) => void;
	/** 勾选/取消勾选 */
	onTogglePath: (relPath: string) => void;
	/** 点击行（定位左侧 diff 段） */
	onSelectPath: (relPath: string) => void;
	/** 筛选输入框占位文案 */
	filterPlaceholder: string;
}) {
	const keyword = filterText.trim().toLowerCase();
	const visiblePaths = keyword
		? paths.filter((p) => p.toLowerCase().includes(keyword))
		: paths;

	return (
		<div className="ref-aic-tree">
			<div className="ref-aic-tree-filter">
				<input
					type="text"
					className="ref-aic-tree-filter-input"
					value={filterText}
					placeholder={filterPlaceholder}
					onChange={(e) => onFilterTextChange(e.target.value)}
				/>
			</div>
			<div className="ref-aic-tree-list">
				{visiblePaths.map((relPath) => {
					const name = relPath.split('/').pop() ?? relPath;
					const dir = relPath.includes('/') ? relPath.slice(0, relPath.lastIndexOf('/')) : '';
					const additions = additionsByPath.get(relPath) ?? 0;
					const deletions = deletionsByPath.get(relPath) ?? 0;
					return (
						<div
							key={relPath}
							className="ref-aic-tree-row"
							onClick={() => onSelectPath(relPath)}
						>
							<input
								type="checkbox"
								className="ref-aic-tree-check"
								checked={selectedPaths.has(relPath)}
								onClick={(e) => e.stopPropagation()}
								onChange={() => onTogglePath(relPath)}
							/>
							<FileTypeIcon fileName={name} isDirectory={false} className="ref-aic-tree-icon" />
							<span className="ref-aic-tree-name" title={relPath}>
								{name}
								{dir ? <span className="ref-aic-tree-dir"> {dir}</span> : null}
							</span>
							<span className="ref-aic-tree-stats">
								{additions > 0 ? <span className="ref-tcb-add">+{additions}</span> : null}
								{deletions > 0 ? <span className="ref-tcb-del">-{deletions}</span> : null}
							</span>
						</div>
					);
				})}
				{visiblePaths.length === 0 ? <div className="ref-aic-tree-empty">—</div> : null}
			</div>
		</div>
	);
});
