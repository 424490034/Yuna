/**
 * 围栏代码块头部图标：行号开关与自动换行开关。
 */

/** 行号开关图标：左侧序号列加右侧文本线 */
export function LineNumbersIcon() {
	return (
		<svg
			width="16"
			height="16"
			viewBox="0 0 16 16"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.4"
			strokeLinecap="round"
			aria-hidden
		>
			<path d="M2 3.5h1.4M2 8h1.4M2 12.5h1.4" />
			<path d="M6 3.5h8M6 8h8M6 12.5h8" />
		</svg>
	);
}

/** 自动换行开关图标：折返箭头示意长行换行 */
export function WordWrapIcon() {
	return (
		<svg
			width="16"
			height="16"
			viewBox="0 0 16 16"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.4"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden
		>
			<path d="M2 4h12" />
			<path d="M2 8h9.5a2.5 2.5 0 0 1 0 5H8" />
			<path d="M10 11l-2 2 2 2" />
			<path d="M2 12h2" />
		</svg>
	);
}
