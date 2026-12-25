/**
 * 外观设置字段：左侧标签与说明 + 右侧控件，沿用 Yuna 外观面板的统一排版。
 */
import type { ReactNode } from 'react';

/** 外观字段属性 */
interface AppearanceThemeFieldProps {
	/** 字段标题 */
	label: string;
	/** 字段说明 */
	description?: string;
	/** 右侧控件 */
	children: ReactNode;
}

/** 外观设置字段 */
export function ThemeField({ label, description, children }: AppearanceThemeFieldProps) {
	return (
		<div className="ref-appearance-theme-row">
			<div className="ref-appearance-theme-row-copy">
				<div className="ref-appearance-theme-row-label">{label}</div>
				{description ? <p className="ref-appearance-theme-row-desc">{description}</p> : null}
			</div>
			<div className="ref-appearance-theme-row-control">{children}</div>
		</div>
	);
}
