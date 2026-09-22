import { memo, useCallback, useState } from 'react';
import { Checkbox, Dropdown, Input } from 'antd';
import { FileTypeIcon } from '../common/fileTypeIcons';
import { EditorThemeModal } from '../common/editorThemeModal.styles';
import { useI18n } from '../../i18n';
import type { YunaFolder } from '../../utils/workspaceFolders';

/** 参考项目 SCM 写操作子集（由 useReferenceGitActions 提供，rootKey 由组件透传） */
export type ReferenceScmActions = {
	/** 暂存全部变更 */
	stageAll: (rootKey: string) => Promise<boolean>;
	/** 提交（includeUnstaged 时先暂存全部） */
	commit: (rootKey: string, message: string, includeUnstaged: boolean) => Promise<boolean>;
	/** 推送（无上游自动建立） */
	push: (rootKey: string) => Promise<boolean>;
	/** 本地分支列表 */
	listBranches: (rootKey: string) => Promise<{ branches: string[]; current: string } | null>;
	/** 切换分支 */
	checkoutBranch: (rootKey: string, name: string) => Promise<boolean>;
};

type Props = {
	/** 参考项目 folder（rootKey/name 透传 git 通道与展示） */
	folder: YunaFolder;
	/** 该根变更相对路径列表（空列表 + 非 git 仓库时展示灰态文案） */
	paths: string[];
	/** 该根是否 git 仓库（undefined 表示尚未探测） */
	isRepo: boolean | undefined;
	/** 该根写操作进行中（组内全部按钮 loading/禁用） */
	busy: boolean;
	/** SCM 写操作集合 */
	actions: ReferenceScmActions;
	/** 点击变更文件行打开（编辑器 tab 携带 rootKey） */
	onOpenFile: (rel: string, rootKey: string) => void;
};

/** 提交信息留空时按该根变更路径自动生成（沿用主组提交动作的自动生成语义） */
function buildRefCommitMessage(paths: readonly string[]): string {
	const cleaned = paths.map((p) => p.trim()).filter(Boolean);
	if (cleaned.length === 0) {
		return 'chore: update changes';
	}
	const first = cleaned[0]!.split(/[\\/]/).filter(Boolean).pop() ?? cleaned[0]!;
	if (cleaned.length === 1) {
		return `chore: update ${first}`.slice(0, 72);
	}
	return `chore: update ${first} and ${cleaned.length - 1} more`.slice(0, 72);
}

/**
 * 参考项目 SCM 分组：组头（名称 + 计数 + 写操作）+ 简化变更列表。
 *
 * 与主组（agent 右栏 CommitModal）同语义的操作集：暂存全部 / 提交 / 推送 / 分支切换，
 * 全部经 rootKey 透传走 gitRpc 多根通道；提交信息输入以轻量 Modal 复用同一交互模式。
 * 非 git 仓库根显示灰态文案且不提供写操作入口。
 */
export const ReferenceScmGroup = memo(function ReferenceScmGroup({
	folder,
	paths,
	isRepo,
	busy,
	actions,
	onOpenFile,
}: Props) {
	const { t } = useI18n();
	// 提交弹窗可见与输入（弹窗内轻量复用主组提交流程语义）
	const [commitOpen, setCommitOpen] = useState(false);
	const [commitMsg, setCommitMsg] = useState('');
	const [includeUnstaged, setIncludeUnstaged] = useState(true);
	const [commitError, setCommitError] = useState<string | null>(null);
	// 分支下拉状态（打开时懒加载分支列表）
	const [branchOpen, setBranchOpen] = useState(false);
	const [branches, setBranches] = useState<string[]>([]);
	const [currentBranch, setCurrentBranch] = useState('');
	const [branchLoading, setBranchLoading] = useState(false);

	/** 打开提交弹窗（复位错误态） */
	const openCommit = useCallback(() => {
		setCommitError(null);
		setCommitOpen(true);
	}, []);

	/** 确认提交：留空自动生成提交信息；请求期间弹窗确认按钮 loading，失败保留弹窗等待重试 */
	const confirmCommit = useCallback(async () => {
		if (busy) {
			return;
		}
		setCommitError(null);
		const message = commitMsg.trim() || buildRefCommitMessage(paths);
		const ok = await actions.commit(folder.rootKey, message, includeUnstaged);
		if (ok) {
			setCommitOpen(false);
			setCommitMsg('');
		} else {
			setCommitError(t('app.commitGenericError'));
		}
	}, [busy, actions, folder.rootKey, commitMsg, includeUnstaged, paths, t]);

	/** 分支下拉展开时懒加载分支列表（非 git 仓库根返回空列表由菜单展示空态） */
	const handleBranchOpenChange = useCallback(
		(open: boolean) => {
			setBranchOpen(open);
			if (!open) {
				return;
			}
			setBranchLoading(true);
			void actions
				.listBranches(folder.rootKey)
				.then((r) => {
					setBranches(r?.branches ?? []);
					setCurrentBranch(r?.current ?? '');
				})
				.finally(() => setBranchLoading(false));
		},
		[actions, folder.rootKey]
	);

	/** 选择分支：切分支后收起下拉（成功与否经 toast 反馈，状态由 refreshStatus 拉平） */
	const handleBranchSelect = useCallback(
		(key: string | number) => {
			setBranchOpen(false);
			void actions.checkoutBranch(folder.rootKey, String(key));
		},
		[actions, folder.rootKey]
	);

	/** 非 git 仓库根：分组仅展示灰态文案（无写操作入口、无变更列表） */
	if (isRepo === false) {
		return (
			<div className="ref-scm-ref-group">
				<div className="ref-scm-group-head">
					<span className="ref-scm-group-name" title={folder.name}>
						{folder.name}
					</span>
					<span className="ref-scm-not-repo">{t('app.scmNotARepo')}</span>
				</div>
			</div>
		);
	}

	return (
		<div className="ref-scm-ref-group">
			<div className="ref-scm-group-head">
				<span className="ref-scm-group-name" title={folder.name}>
					{folder.name}
				</span>
				{paths.length > 0 ? <span className="ref-scm-group-count">{paths.length}</span> : null}
				<div className="ref-scm-ref-actions">
					<button
						type="button"
						className="ref-scm-action-btn"
						title={t('app.scmStageAll')}
						disabled={busy}
						onClick={() => {
							void actions.stageAll(folder.rootKey);
						}}
					>
						{t('app.scmStageAll')}
					</button>
					<button
						type="button"
						className="ref-scm-action-btn"
						title={t('app.commit')}
						disabled={busy}
						onClick={openCommit}
					>
						{t('app.commit')}
					</button>
					<button
						type="button"
						className="ref-scm-action-btn"
						title={t('app.scmPush')}
						disabled={busy}
						onClick={() => {
							void actions.push(folder.rootKey);
						}}
					>
						{t('app.scmPush')}
					</button>
					<Dropdown
						trigger={['click']}
						open={branchOpen}
						onOpenChange={handleBranchOpenChange}
						// info 挂载到父容器内，避免跨窗口遮挡（Modal getContainer 约定）
						getPopupContainer={(node) => node.parentElement ?? document.body}
						menu={{
							items:
								branchLoading || branches.length === 0
									? [{ key: '__empty__', label: branchLoading ? t('common.loading') : '—', disabled: true }]
									: branches.map((name) => ({
											key: name,
											label: name === currentBranch ? `✓ ${name}` : name,
										})),
							onClick: ({ key }) => handleBranchSelect(key),
						}}
					>
						<button type="button" className="ref-scm-action-btn" title={t('app.branch')} disabled={busy}>
							{t('app.branch')}
						</button>
					</Dropdown>
				</div>
			</div>
			<div className="ref-editor-sidebar-file-list">
				{paths.map((rel) => {
					const normalizedRel = rel.replace(/\\/g, '/');
					const fileName = normalizedRel.includes('/')
						? normalizedRel.slice(normalizedRel.lastIndexOf('/') + 1)
						: normalizedRel;
					const dir = normalizedRel.includes('/')
						? normalizedRel.slice(0, normalizedRel.lastIndexOf('/'))
						: folder.name;
					return (
						<button
							key={rel}
							type="button"
							className="ref-editor-sidebar-file-row"
							onClick={() => onOpenFile(rel, folder.rootKey)}
							title={`${folder.name} • ${normalizedRel}`}
						>
							<span className="ref-editor-sidebar-file-icon" aria-hidden>
								<FileTypeIcon fileName={fileName} isDirectory={false} />
							</span>
							<span className="ref-editor-sidebar-file-main">
								<span className="ref-editor-sidebar-file-name">{fileName}</span>
								<span className="ref-editor-sidebar-file-path">{dir}</span>
							</span>
						</button>
					);
				})}
			</div>
			{/* 提交信息弹窗：经 EditorThemeModal 内联渲染在当前窗口组件树内并注入主题变量，确认按钮请求期间 loading */}
			<EditorThemeModal
				open={commitOpen}
				title={t('app.commitYourChanges')}
				okText={t('app.commit')}
				cancelText={t('common.cancel')}
				okButtonProps={{ disabled: busy }}
				confirmLoading={busy}
				getContainer={false}
				zIndex={12000}
				destroyOnHidden
				onOk={() => void confirmCommit()}
				onCancel={() => {
					if (!busy) {
						setCommitOpen(false);
					}
				}}
			>
				<div className="ref-scm-commit-form">
					<Input.TextArea
						value={commitMsg}
						onChange={(e) => setCommitMsg(e.target.value)}
						placeholder={t('app.commitMessage')}
						autoSize={{ minRows: 2, maxRows: 6 }}
					/>
					<p className="ref-scm-commit-hint">{t('app.leaveBlankAutogenerate')}</p>
					<Checkbox
						checked={includeUnstaged}
						onChange={(e) => setIncludeUnstaged(e.target.checked)}
					>
						{t('app.includeUnstaged')}
					</Checkbox>
					{commitError ? <p className="ref-scm-commit-error">{commitError}</p> : null}
				</div>
			</EditorThemeModal>
		</div>
	);
});
