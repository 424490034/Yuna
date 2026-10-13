import { FileTypeIcon } from '../common/fileTypeIcons';
import type { AgentTurnFileChanges } from '../../utils/agentTurnFileChanges';
import { useI18n } from '../../i18n';

/**
 * 按轮「审阅改动」折叠条：跟随每条有改动的 assistant 回复底部。
 * 收起态 = 文件数统计 + Keep/Revert 批量按钮 + 增删行数 + 面板入口；
 * 展开态 = 文件列表（点击文件交给宿主分流：agent 打开右侧面板 / editor 打开 diff tab）。
 * 展开状态由宿主提升管理（↗ 入口需要复用同一状态）。
 */
export type ChangeSummaryBarProps = {
	/** 该轮聚合数据 */
	turn: AgentTurnFileChanges;
	/** 是否展开文件列表（受控） */
	expanded: boolean;
	/** 切换展开态 */
	onToggleExpanded: () => void;
	/** 按轮批量操作进行中（Keep/Revert 按钮 loading 置灰） */
	busy: boolean;
	/** main 进程仍持有快照、可真实撤销的相对路径集合（撤销按钮置灰依据） */
	revertableSnapshotPaths?: ReadonlySet<string>;
	/** 撤销失败提示文案（配合 showNotice 展示） */
	revertNotice: string | null;
	/** 是否展示提示文案（宿主按提示归属轮计算） */
	showNotice: boolean;
	/** 关闭提示文案 */
	onDismissNotice: () => void;
	/** 点击文件（宿主分流：agent→右侧面板并定位 / editor→编辑器 diff tab） */
	onOpenFile: (relPath: string, startLine?: number, diff?: string | null) => void;
	/** 点击 ↗（agent→直接打开右侧面板；editor→等同展开列表） */
	onOpenPanel: () => void;
	/** 按轮批量保留 */
	onKeepFiles: (paths: string[]) => void;
	/** 按轮批量撤销 */
	onRevertFiles: (paths: string[]) => void;
	/** 单文件保留 */
	onKeepFile: (relPath: string) => void;
	/** 单文件撤销 */
	onRevertFile: (relPath: string) => void;
};

/** 取路径最后一段作为展示名 */
function basename(p: string): string {
	const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
	return i >= 0 ? p.slice(i + 1) : p;
}

/** 取路径的目录部分（展示灰色相对路径） */
function dirname(p: string): string {
	const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
	return i >= 0 ? p.slice(0, i) : '';
}

export function ChangeSummaryBar({
	turn,
	expanded,
	onToggleExpanded,
	busy,
	revertableSnapshotPaths,
	revertNotice,
	showNotice,
	onDismissNotice,
	onOpenFile,
	onOpenPanel,
	onKeepFiles,
	onRevertFiles,
	onKeepFile,
	onRevertFile,
}: ChangeSummaryBarProps) {
	const { t } = useI18n();

	/** 撤销是否整体可用（快照集合缺省时视为可用，保持向后兼容） */
	const hasAnyRevertable = revertableSnapshotPaths ? revertableSnapshotPaths.size > 0 : true;
	/** 单文件是否可撤销 */
	const isFileRevertable = (relPath: string) =>
		revertableSnapshotPaths ? revertableSnapshotPaths.has(relPath) : true;

	return (
		<div className="ref-tcb">
			<div className="ref-tcb-header">
				<button
					type="button"
					className="ref-tcb-toggle"
					onClick={onToggleExpanded}
					aria-expanded={expanded}
					title={turn.userPrompt}
				>
					<FileTypeIcon fileName="folder" isDirectory className="ref-tcb-icon" />
					<span className="ref-tcb-count">
						{t('agent.changes.summary', { count: turn.changes.length })}
					</span>
					<svg
						className={`ref-tcb-chevron ${expanded ? 'is-open' : ''}`}
						width="12"
						height="12"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						strokeWidth="2.5"
						strokeLinecap="round"
						strokeLinejoin="round"
					>
						<path d="M6 9l6 6 6-6" />
					</svg>
				</button>
				<span className="ref-tcb-actions">
					<span className="ref-tcb-review-btns">
						<button
							type="button"
							className="ref-tcb-btn ref-tcb-btn--keep"
							disabled={busy}
							onClick={() => onKeepFiles(turn.changes.map((f) => f.path))}
						>
							{t('agent.keepAll')}
						</button>
						<button
							type="button"
							className="ref-tcb-btn ref-tcb-btn--revert"
							disabled={busy || !hasAnyRevertable}
							title={hasAnyRevertable ? undefined : t('agent.revert.unavailableTooltip')}
							onClick={() => onRevertFiles(turn.changes.map((f) => f.path))}
						>
							{t('agent.revertAll')}
						</button>
					</span>
					<span className="ref-tcb-stats">
						{turn.additions > 0 ? <span className="ref-tcb-add">+{turn.additions}</span> : null}
						{turn.deletions > 0 ? <span className="ref-tcb-del">-{turn.deletions}</span> : null}
					</span>
					<button
						type="button"
						className="ref-tcb-open-btn"
						title={t('agent.changes.openPanel')}
						aria-label={t('agent.changes.openPanel')}
						onClick={onOpenPanel}
					>
						<svg
							width="13"
							height="13"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="2.2"
							strokeLinecap="round"
							strokeLinejoin="round"
						>
							<path d="M7 17L17 7" />
							<path d="M9 7h8v8" />
						</svg>
					</button>
				</span>
			</div>

			{showNotice && revertNotice ? (
				<div className="ref-tcb-notice" role="alert">
					<span className="ref-tcb-notice-text">{revertNotice}</span>
					<button
						type="button"
						className="ref-tcb-notice-close"
						onClick={onDismissNotice}
						aria-label={t('common.dismiss')}
						title={t('common.dismiss')}
					>
						<svg
							width="12"
							height="12"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="2.5"
							strokeLinecap="round"
							strokeLinejoin="round"
						>
							<line x1="18" y1="6" x2="6" y2="18" />
							<line x1="6" y1="6" x2="18" y2="18" />
						</svg>
					</button>
				</div>
			) : null}

			{expanded ? (
				<div className="ref-tcb-list">
					{turn.changes.map((f) => {
						const name = basename(f.path);
						const dir = dirname(f.path);
						return (
							<div key={f.path} className="ref-tcb-row-wrap">
								<button
									type="button"
									className="ref-tcb-row"
									title={f.path}
									onClick={() => onOpenFile(f.path, f.startLine, f.diff ?? null)}
								>
									<FileTypeIcon fileName={name} isDirectory={false} className="ref-tcb-file-icon" />
									<span className="ref-tcb-name">{name}</span>
									{dir ? <span className="ref-tcb-dir">{dir}</span> : null}
									<span className="ref-tcb-row-stats">
										{f.additions > 0 ? <span className="ref-tcb-add">+{f.additions}</span> : null}
										{f.deletions > 0 ? <span className="ref-tcb-del">-{f.deletions}</span> : null}
									</span>
								</button>
								<span className="ref-tcb-file-actions">
									<button
										type="button"
										className="ref-tcb-file-btn ref-tcb-file-btn--keep"
										title={t('agent.keepFile')}
										disabled={busy}
										onClick={(e) => {
											e.stopPropagation();
											onKeepFile(f.path);
										}}
									>
										<svg
											width="13"
											height="13"
											viewBox="0 0 24 24"
											fill="none"
											stroke="currentColor"
											strokeWidth="2.5"
											strokeLinecap="round"
											strokeLinejoin="round"
										>
											<polyline points="20 6 9 17 4 12" />
										</svg>
									</button>
									<button
										type="button"
										className="ref-tcb-file-btn ref-tcb-file-btn--revert"
										title={isFileRevertable(f.path) ? t('agent.revertFile') : t('agent.revert.unavailableTooltip')}
										disabled={busy || !isFileRevertable(f.path)}
										onClick={(e) => {
											e.stopPropagation();
											onRevertFile(f.path);
										}}
									>
										<svg
											width="13"
											height="13"
											viewBox="0 0 24 24"
											fill="none"
											stroke="currentColor"
											strokeWidth="2.5"
											strokeLinecap="round"
											strokeLinejoin="round"
										>
											<line x1="18" y1="6" x2="6" y2="18" />
											<line x1="6" y1="6" x2="18" y2="18" />
										</svg>
									</button>
								</span>
							</div>
						);
					})}
				</div>
			) : null}
		</div>
	);
}
