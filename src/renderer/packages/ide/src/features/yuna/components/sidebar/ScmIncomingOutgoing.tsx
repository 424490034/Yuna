/**
 * 提交图「待拉取 / 待推送」分组：展示上游独有（incoming）与本地独有（outgoing）提交，
 * 点击行展开该提交的变更文件（复用 ScmCommitContentView）。
 */
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { ScmCommitContentView, type CommitFileEntry } from './ScmCommitContentView';
import type { ScmViewMode } from '../../hooks/useScmViewPrefs';

type Shell = NonNullable<Window['yunaShell']>;

/** 上游差异提交条目（git:logRange 返回形状） */
interface RangeCommit {
	hash: string;
	subject: string;
	author: string;
	/** 作者时间（unix 秒） */
	date: number;
}

type Props = {
	shell: Shell | undefined;
	/** 目标根（主项目 'main'；参考根 rootKey） */
	rootKey: string;
	/** 提交内容视图模式（展开提交变更文件用） */
	historyViewMode: ScmViewMode;
	/** 点击变更文件：编辑器 tab 打开 hash^ ↔ hash 内联 diff */
	onOpenCommitFile?: (rel: string, hash: string, rootKey: string) => void;
	/** 重取信号（如领先/落后计数变化触发；值变化即重取） */
	reloadSignal?: number;
	/** 是否展示「待拉取」分组 */
	showIncoming?: boolean;
	/** 是否展示「待推送」分组 */
	showOutgoing?: boolean;
};

/** 提交图「待拉取/待推送」分组组件（两者皆空或均关闭时不渲染） */
export const ScmIncomingOutgoing = memo(function ScmIncomingOutgoing({
	shell,
	rootKey,
	historyViewMode,
	onOpenCommitFile,
	reloadSignal,
	showIncoming = true,
	showOutgoing = true,
}: Props) {
	const { t } = useI18n();
	const [incoming, setIncoming] = useState<RangeCommit[]>([]);
	const [outgoing, setOutgoing] = useState<RangeCommit[]>([]);
	// 展开的提交 hash 与其变更文件
	const [expanded, setExpanded] = useState<string | null>(null);
	const [expandedFiles, setExpandedFiles] = useState<CommitFileEntry[]>([]);
	const [filesLoading, setFilesLoading] = useState(false);
	// 详情请求竞态守卫（hash = 最新一次展开请求）
	const reqRef = useRef<string | null>(null);

	// info 拉取上游差异提交；根或重取信号变化时重取
	useEffect(() => {
		if (!shell) {
			return;
		}
		let disposed = false;
		void (async () => {
			try {
				const r = (await shell.invoke('git:logRange', 50, rootKey)) as {
					ok?: boolean;
					incoming?: RangeCommit[];
					outgoing?: RangeCommit[];
				};
				if (disposed) {
					return;
				}
				setIncoming(Array.isArray(r?.incoming) ? r.incoming : []);
				setOutgoing(Array.isArray(r?.outgoing) ? r.outgoing : []);
			} catch {
				if (!disposed) {
					setIncoming([]);
					setOutgoing([]);
				}
			}
		})();
		return () => {
			disposed = true;
		};
	}, [shell, rootKey, reloadSignal]);

	/** 展开/收起某提交的变更文件（懒加载 showCommit；竞态失效丢弃过期响应） */
	const toggle = useCallback(
		async (hash: string) => {
			if (expanded === hash) {
				setExpanded(null);
				return;
			}
			setExpanded(hash);
			setExpandedFiles([]);
			if (!shell) {
				return;
			}
			reqRef.current = hash;
			setFilesLoading(true);
			try {
				const r = (await shell.invoke('git:showCommit', hash, rootKey)) as { ok?: boolean; files?: CommitFileEntry[] };
				if (reqRef.current !== hash) {
					return;
				}
				setExpandedFiles(Array.isArray(r?.files) ? r.files : []);
			} catch {
				if (reqRef.current === hash) {
					setExpandedFiles([]);
				}
			} finally {
				if (reqRef.current === hash) {
					setFilesLoading(false);
				}
			}
		},
		[expanded, shell, rootKey],
	);

	if ((!showIncoming || incoming.length === 0) && (!showOutgoing || outgoing.length === 0)) {
		return null;
	}

	/** 渲染一个分组（待拉取 / 待推送） */
	const renderGroup = (label: string, items: RangeCommit[]) => (
		<div className="ref-scm-range-group" key={label}>
			<div className="ref-scm-range-head">
				<span className="ref-scm-range-head-label">{label}</span>
				<span className="ref-scm-range-count">{items.length}</span>
			</div>
			{items.map((commit) => (
				<div key={commit.hash} className="ref-scm-range-item">
					<button
						type="button"
						className={`ref-scm-range-row ${expanded === commit.hash ? 'is-expanded' : ''}`}
						title={`${commit.author}\n${commit.subject}`}
						onClick={() => void toggle(commit.hash)}
					>
						<span className="ref-scm-range-subject">{commit.subject}</span>
						<span className="ref-scm-range-hash">{commit.hash.slice(0, 7)}</span>
					</button>
					{expanded === commit.hash ? (
						<div className="ref-scm-graph-detail">
							{filesLoading ? (
								<div className="ref-scm-graph-detail-file">{t('common.loading')}</div>
							) : expandedFiles.length === 0 ? (
								<div className="ref-scm-graph-detail-file">{t('scm.noFiles')}</div>
							) : (
								<ScmCommitContentView
									files={expandedFiles}
									viewMode={historyViewMode}
									onOpenFile={(rel) => onOpenCommitFile?.(rel, commit.hash, rootKey)}
								/>
							)}
						</div>
					) : null}
				</div>
			))}
		</div>
	);

	return (
		<div className="ref-scm-range">
			{showIncoming && incoming.length > 0 ? renderGroup(t('scm.incoming'), incoming) : null}
			{showOutgoing && outgoing.length > 0 ? renderGroup(t('scm.outgoing'), outgoing) : null}
		</div>
	);
});
