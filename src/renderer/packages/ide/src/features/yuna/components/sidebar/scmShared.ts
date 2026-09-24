/** SCM 共享小工具（徽标类名映射；与文件树 git 徽标色板一致） */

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
