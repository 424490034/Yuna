/** SCM 共享小工具（徽标类名映射；与文件树 git 徽标色板一致） */
import type { TFunction } from '../../i18n';
import type { GitSyncSummary } from '../../hooks/useGitIntegration';

/** 领先/落后 → Sync 提示文案（仅拉取 / 仅推送 / 拉取并推送） */
export function syncTooltip(t: TFunction, sync: GitSyncSummary | undefined, fallback: string): string {
	if (!sync || !sync.hasUpstream) {
		return fallback;
	}
	if (sync.behind > 0 && sync.ahead > 0) {
		return t('scm.syncTooltipPullPush', { behind: sync.behind, ahead: sync.ahead });
	}
	if (sync.behind > 0) {
		return t('scm.syncTooltipPull', { count: sync.behind });
	}
	if (sync.ahead > 0) {
		return t('scm.syncTooltipPush', { count: sync.ahead });
	}
	return fallback;
}

/** XY 状态 → 徽标类名（U/M/A/D/I/R/C 各自着色；未跟踪恒用 U 色） */
export function statusBadgeClass(xy: string): string {
	if (xy === '??') {
		return 'ref-scm-badge--u';
	}
	const k = (xy.replace(/\./g, '').slice(-1) || 'M').toLowerCase();
	switch (k) {
		case 'u':
			return 'ref-scm-badge--u';
		case 'a':
			return 'ref-scm-badge--a';
		case 'd':
			return 'ref-scm-badge--d';
		case 'i':
			return 'ref-scm-badge--i';
		case 'r':
		case 'c':
			return 'ref-scm-badge--misc';
		case 'm':
		default:
			return 'ref-scm-badge--m';
	}
}

/** 提交文件状态字母（--name-status 单字母）→ 徽标类名（r/c/t 等归 misc，与 statusBadgeClass 色板一致） */
export function commitStatusBadgeClass(status: string): string {
	const k = status.trim().charAt(0).toUpperCase();
	switch (k) {
		case 'A':
			return 'ref-scm-badge--a';
		case 'D':
			return 'ref-scm-badge--d';
		case 'U':
			return 'ref-scm-badge--u';
		case 'I':
			return 'ref-scm-badge--i';
		case 'M':
			return 'ref-scm-badge--m';
		default:
			return 'ref-scm-badge--misc';
	}
}
