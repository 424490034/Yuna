/**
 * 分支选择弹框：Ctrl+P 式居中快速选择，复用 SCM 分支浮层。
 *
 * 打开时静默同步分支列表；支持搜索、键盘导航、检出与新建分支。
 */

import { useEffect, useRef, useState, type RefObject } from 'react';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import { ScmBranchQuickPick } from '../../../../../../agent-chat/src/components/sidebar/scm/ScmBranchQuickPick';
import { useScmRemoteBranchList } from '../../../../../../agent-chat/src/components/sidebar/scm/useScmRemoteBranchList';
type ShellApi = NonNullable<Window['yunaShell']>;

type Props = {
	open: boolean;
	onClose: () => void;
	anchorRef: RefObject<HTMLElement | null>;
	shell: ShellApi | null;
	repoReady: boolean;
	/** 由 refreshGit 预取，打开时直接展示 */
	branches: string[];
	listCurrent: string;
	onBranchListFresh?: (branches: string[], current: string) => void;
	displayBranch: string;
	onAfterGitChange: () => void;
	onNotify: (ok: boolean, message: string) => void;
};

export function GitBranchPickerDropdown({
	open,
	onClose,
	shell,
	repoReady,
	branches,
	listCurrent,
	onBranchListFresh,
	displayBranch,
	onAfterGitChange,
	onNotify,
}: Props) {
	const { t } = useI18n();
	const [listFetchErr, setListFetchErr] = useState('');
	const [listRefreshing, setListRefreshing] = useState(false);
	const [busy, setBusy] = useState(false);
	const [newBranchDraft, setNewBranchDraft] = useState('');
	// 分支列表最新引用（避免 effect 依赖触发重复请求）
	const branchesRef = useRef(branches);
	branchesRef.current = branches;
	// 远程分支列表（弹框打开时拉取，与本地分支分组展示）
	const { remoteBranches } = useScmRemoteBranchList({
		shell: shell ?? undefined,
		open: open && repoReady,
	});

	/** 每次打开时在后台静默同步列表（有预取数据时不显示加载态） */
	useEffect(() => {
		if (!open || !shell || !repoReady) {
			return;
		}
		let cancelled = false;
		setListFetchErr('');
		setListRefreshing(branchesRef.current.length === 0);
		void (async () => {
			const r = (await shell.invoke('git:listBranches')) as
				| { ok: true; branches: string[]; current: string }
				| { ok: false; error?: string };
			if (cancelled) {
				return;
			}
			setListRefreshing(false);
			if (r.ok) {
				onBranchListFresh?.(
					Array.isArray(r.branches) ? r.branches : [],
					typeof r.current === 'string' ? r.current : '',
				);
			} else {
				setListFetchErr(r.error ?? t('git.branchPicker.loadFailed'));
			}
		})();
		return () => {
			cancelled = true;
		};
		// info 故意不依赖 branches：否则列表更新后会重复请求
	}, [open, shell, repoReady, onBranchListFresh, t]);

	// 关闭后清理临时的错误与草稿
	useEffect(() => {
		if (open) {
			return;
		}
		setNewBranchDraft('');
		setListFetchErr('');
		setListRefreshing(false);
	}, [open]);

	/** 当前分支（列表未返回时回退展示值） */
	const effectiveCurrent =
		listCurrent || (displayBranch !== '—' ? displayBranch : '');

	/** 检出分支 */
	const onSelectBranch = async (name: string) => {
		if (!shell || busy || name === effectiveCurrent) {
			onClose();
			return;
		}
		setBusy(true);
		const r = (await shell.invoke('git:checkoutBranch', name)) as {
			ok: boolean;
			error?: string;
		};
		setBusy(false);
		if (r.ok) {
			onNotify(true, t('git.branchPicker.switched', { name }));
			onAfterGitChange();
			onClose();
		} else {
			onNotify(false, r.error ?? t('git.branchPicker.switchFailed'));
		}
	};

	/** 检出远程分支（已有跟踪本地分支则切本地，否则建立本地跟踪分支） */
	const onSelectRemoteBranch = async (name: string) => {
		if (!shell || busy) {
			onClose();
			return;
		}
		setBusy(true);
		const r = (await shell.invoke('git:checkoutRemoteBranch', name)) as {
			ok: boolean;
			error?: string;
		};
		setBusy(false);
		if (r.ok) {
			onNotify(true, t('git.branchPicker.switched', { name }));
			onAfterGitChange();
			onClose();
		} else {
			onNotify(false, r.error ?? t('git.branchPicker.switchFailed'));
		}
	};

	/** 新建分支并检出 */
	const submitCreate = async () => {
		const name = newBranchDraft.trim();
		if (!shell || !name || busy) {
			return;
		}
		setBusy(true);
		const r = (await shell.invoke('git:createBranch', name)) as {
			ok: boolean;
			error?: string;
		};
		setBusy(false);
		if (r.ok) {
			onNotify(true, t('git.branchPicker.created', { name }));
			onAfterGitChange();
			setNewBranchDraft('');
			onClose();
		} else {
			onNotify(false, r.error ?? t('git.branchPicker.createFailed'));
		}
	};

	const showLoading = repoReady && branches.length === 0 && listRefreshing;
	const showListErr =
		repoReady && listFetchErr && !listRefreshing && branches.length === 0;

	return (
		<ScmBranchQuickPick
			open={open}
			branches={branches}
			remoteBranches={remoteBranches}
			current={effectiveCurrent}
			loading={showLoading}
			loadingLabel={t('git.branchPicker.loading')}
			error={showListErr ? listFetchErr : undefined}
			busy={busy}
			onSelect={(name) => void onSelectBranch(name)}
			onSelectRemote={(name) => void onSelectRemoteBranch(name)}
			onClose={onClose}
			newDraft={newBranchDraft}
			newPlaceholder={t('git.branchPicker.newBranchPlaceholder')}
			onNewDraftChange={setNewBranchDraft}
			onNewSubmit={submitCreate}
		/>
	);
}
