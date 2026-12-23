/** 工具卡类别图标：按类别渲染统一风格 SVG，纯图标并带 aria-label / title。 */

import { useMemo, type ReactElement } from 'react';
import { useI18n } from '../../i18n';
import type { ToolCategory } from '../../utils/toolCategory';

/** 类别到 i18n 文案键的映射 */
const TOOL_CATEGORY_LABEL_KEYS: Record<ToolCategory, string> = {
	shell: 'agent.toolCategory.shell',
	read: 'agent.toolCategory.read',
	edit: 'agent.toolCategory.edit',
	search: 'agent.toolCategory.search',
	web: 'agent.toolCategory.web',
	todo: 'agent.toolCategory.todo',
	subagent: 'agent.toolCategory.subagent',
	mcp: 'agent.toolCategory.mcp',
	default: 'agent.toolCategory.default',
};

/** 各类别图标路径（统一 24×24 线性风格） */
function renderCategoryPaths(category: ToolCategory): ReactElement {
	switch (category) {
		case 'shell':
			return (
				<>
					<rect x="3" y="4" width="18" height="16" rx="2.5" />
					<path d="M7 9l3 3-3 3" />
					<path d="M12 15h5" />
				</>
			);
		case 'read':
			return (
				<>
					<path d="M5 4a2 2 0 0 1 2-2h7l5 5v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z" />
					<path d="M14 2v5h5" />
					<path d="M8 12h8M8 16h6" />
				</>
			);
		case 'edit':
			return (
				<>
					<path d="M12 20h9" />
					<path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z" />
				</>
			);
		case 'search':
			return (
				<>
					<circle cx="11" cy="11" r="7" />
					<path d="M21 21l-4.3-4.3" />
				</>
			);
		case 'web':
			return (
				<>
					<circle cx="12" cy="12" r="9" />
					<path d="M3 12h18" />
					<path d="M12 3a14.5 14.5 0 0 1 0 18M12 3a14.5 14.5 0 0 0 0 18" />
				</>
			);
		case 'todo':
			return (
				<>
					<rect x="3" y="4" width="18" height="16" rx="2" />
					<path d="M7 9l1.5 1.5L11 8" />
					<path d="M7 15l1.5 1.5L11 14" />
					<path d="M14 9h4M14 15h4" />
				</>
			);
		case 'subagent':
			return (
				<>
					<circle cx="9" cy="8" r="3" />
					<path d="M3.5 20a5.5 5.5 0 0 1 11 0" />
					<path d="M16 8h5M18.5 5.5v5" />
				</>
			);
		case 'mcp':
			return (
				<>
					<path d="M9.5 4.5A1.5 1.5 0 0 1 11 3a1.5 1.5 0 0 1 1.5 1.5V6h3.5a1 1 0 0 1 1 1v3.5h1.5A1.5 1.5 0 0 1 20 12a1.5 1.5 0 0 1-1.5 1.5H17V17a1 1 0 0 1-1 1h-3.5v1.5A1.5 1.5 0 0 1 11 21a1.5 1.5 0 0 1-1.5-1.5V18H6a1 1 0 0 1-1-1v-3.5H3.5A1.5 1.5 0 0 1 2 12a1.5 1.5 0 0 1 1.5-1.5H5V7a1 1 0 0 1 1-1h3.5V4.5Z" />
				</>
			);
		default:
			return (
				<>
					<path d="M14.7 6.3a4 4 0 0 0-5 5L3 18a2.1 2.1 0 0 0 3 3l6.7-6.7a4 4 0 0 0 5-5l-2.5 2.5-2.5-.5-.5-2.5z" />
				</>
			);
	}
}

/** 类别图标 Props */
interface ToolCategoryIconProps {
	/** 工具类别 */
	category: ToolCategory;
}

/** 工具卡类别图标：图标本身承载 aria-label 与 title，不再重复渲染可见文字 */
export function ToolCategoryIcon({ category }: ToolCategoryIconProps) {
	const { t } = useI18n();
	// info 类别文案随语言切换，缺失时回退到类别键名
	const label = useMemo(() => t(TOOL_CATEGORY_LABEL_KEYS[category]), [category, t]);
	return (
		<svg
			className="ref-tool-card-icon"
			width="14"
			height="14"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.8"
			strokeLinecap="round"
			strokeLinejoin="round"
			role="img"
			aria-label={label}
		>
			<title>{label}</title>
			{renderCategoryPaths(category)}
		</svg>
	);
}
