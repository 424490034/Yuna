import { useMemo } from 'react';
import { AgentDiffCard } from './AgentDiffCard';
import { FileTypeIcon } from '../common/fileTypeIcons';
import { useI18n } from '../../i18n';
import type { AgentPendingPatch } from '../../types/ipcTypes';

/**
 * 待审补丁折叠条：跟随最近一轮 assistant 回复底部。
 * 折叠态 = 「N 块补丁 · N 个路径」统计 + 全部应用 / 放弃全部；
 * 展开态 = 每条补丁一行（路径 + 应用此项 + diff 预览）。
 * 展开状态由宿主受控管理；外壳复用按轮改动折叠条（ref-tcb）的视觉语言。
 */
export type ChangeReviewBarProps = {
	/** 待应用的补丁队列（属于最近一轮 done 的模型输出） */
	patches: AgentPendingPatch[];
	/** 是否展开补丁列表（受控） */
	expanded: boolean;
	/** 切换展开态 */
	onToggleExpanded: () => void;
	/** 审批操作进行中（按钮置灰防重复提交） */
	busy: boolean;
	/** 当前工作区根路径，用于把 diff 内绝对路径转为相对路径 */
	workspaceRoot?: string | null;
	/** 外层附加类名（宿主按消息行语义注入） */
	className?: string;
	/** 点击补丁预览：打开该文件并定位（agent 打开右侧面板 / editor 打开 diff tab） */
	onOpenFile?: (
		relPath: string,
		revealLine?: number,
		revealEndLine?: number,
		options?: { diff?: string | null }
	) => void;
	/** 全部应用 */
	onApplyAll: () => void;
	/** 放弃全部 */
	onDiscard: () => void;
	/** 应用单条补丁 */
	onApplyOne: (id: string) => void;
};

/** 从 diff 文本提取展示用相对路径（取 +++/--- 首个变更路径） */
function patchDisplayPath(relPath: string | null | undefined, chunk: string, fallback: string): string {
	const direct = (relPath ?? '').trim();
	if (direct) {
		return direct;
	}
	return fallback || chunk.split('\n').find((line) => line.trim())?.trim() || '';
}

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

export function ChangeReviewBar({
	patches,
	expanded,
	onToggleExpanded,
	busy,
	workspaceRoot,
	className,
	onOpenFile,
	onApplyAll,
	onDiscard,
	onApplyOne,
}: ChangeReviewBarProps) {
	const { t } = useI18n();

	/** 补丁涉及的不同路径数（缺路径时以补丁 id 兜底，避免统计为 0） */
	const pathCount = useMemo(
		() => new Set(patches.map((p) => p.relPath?.trim() || p.id)).size,
		[patches]
	);
	/** 未知路径兜底文案 */
	const unknownPath = t('agent.review.unknownPath');

	if (patches.length === 0) {
		return null;
	}

	return (
		<div
			className={className ? `ref-tcb ${className}` : 'ref-tcb'}
			role="region"
			aria-label={t('agent.review.regionAria')}
		>
			<div className="ref-tcb-header">
				<button
					type="button"
					className="ref-tcb-toggle"
					onClick={onToggleExpanded}
					aria-expanded={expanded}
					title={t('agent.review.title')}
				>
					<FileTypeIcon fileName="folder" isDirectory className="ref-tcb-icon" />
					<span className="ref-tcb-count">
						{t('agent.review.meta', { patches: patches.length, paths: pathCount })}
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
							onClick={onApplyAll}
						>
							{t('agent.review.applyAll')}
						</button>
						<button
							type="button"
							className="ref-tcb-btn ref-tcb-btn--revert"
							disabled={busy}
							onClick={onDiscard}
						>
							{t('agent.review.discardAll')}
						</button>
					</span>
				</span>
			</div>

			{expanded ? (
				<div className="ref-crb-list">
					{patches.map((p) => {
						const displayPath = patchDisplayPath(p.relPath, p.chunk, unknownPath);
						const name = basename(displayPath) || unknownPath;
						const dir = dirname(displayPath);
						return (
							<div key={p.id} className="ref-crb-row">
								<div className="ref-crb-row-head">
									<span className="ref-crb-row-label" title={displayPath}>
										<FileTypeIcon fileName={name} isDirectory={false} className="ref-tcb-file-icon" />
										<span className="ref-tcb-name">{name}</span>
										{dir ? <span className="ref-tcb-dir">{dir}</span> : null}
									</span>
									<button
										type="button"
										className="ref-tcb-btn ref-tcb-btn--keep ref-crb-apply"
										title={t('agent.review.applyOne')}
										disabled={busy}
										onClick={() => onApplyOne(p.id)}
									>
										{t('agent.review.applyOne')}
									</button>
								</div>
								<div className="ref-crb-preview">
									<AgentDiffCard diff={p.chunk} workspaceRoot={workspaceRoot} onOpenFile={onOpenFile} />
								</div>
							</div>
						);
					})}
				</div>
			) : null}
		</div>
	);
}
