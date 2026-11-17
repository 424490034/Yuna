/**
 * ExtensionsProgress — 扩展行内安装进度条（官方 installing 语义：不确定态条纹）。
 */

import type { ExtInstallProgress } from '../../extensions/extensionsClient';

/** 组件 props */
export function ExtensionsProgress({ progress }: { progress: ExtInstallProgress }) {
	// 总字节（未知按 0 → 不确定态）
	const total = progress.total ?? 0;
	// 百分比（已知总量时按比例；CSS 变量驱动填充宽度，避免内联样式）
	const percent = total > 0 ? Math.min(100, Math.floor(((progress.received ?? 0) / total) * 100)) : 0;
	return (
		<div
			className="ref-extensions-progress"
			role="progressbar"
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={percent}
			aria-busy="true"
			data-percent={percent}
		>
			<span className="ref-extensions-progress-fill" data-width={percent} />
		</div>
	);
}
