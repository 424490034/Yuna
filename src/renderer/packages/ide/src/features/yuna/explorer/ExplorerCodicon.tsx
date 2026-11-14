/**
 * ExplorerCodicon — 资源管理器操作项 codicon 字形（字模由 fileIcons 的 ExplorerIconFonts 注入）：
 * 码位取 VS Code codiconsLibrary.ts 原值，用于标题栏/节头工具栏按钮与菜单图标。
 */

import styled from 'styled-components';

/** codicon 字形 span（16px 行内居中，颜色随上下文继承） */
const Glyph = styled.span`
	font-family: 'yuna-codicon';
	font-size: 16px;
	font-style: normal;
	font-weight: normal;
	line-height: 1;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	-webkit-font-smoothing: antialiased;
	-moz-osx-font-smoothing: grayscale;
`;

/** codicon 码位（VS Code codiconsLibrary.ts 原值） */
export const CodiconCode = {
	/** add（+） */
	add: 0xea60,
	/** close（×） */
	close: 0xea76,
	/** ellipsis（…） */
	ellipsis: 0xea7c,
	/** new-file */
	newFile: 0xea7f,
	/** new-folder */
	newFolder: 0xea80,
	/** go-to-file（在资源管理器中显示） */
	goToFile: 0xea94,
	/** arrow-up */
	arrowUp: 0xeaa1,
	/** chevron-down */
	chevronDown: 0xeab4,
	/** chevron-right */
	chevronRight: 0xeab6,
	/** collapse-all */
	collapseAll: 0xeac5,
	/** close-all（关闭全部） */
	closeAll: 0xeac1,
	/** save-all（保存全部） */
	saveAll: 0xeb49,
	/** refresh */
	refresh: 0xeb37,
	/** sort-precedence（排序切换） */
	sortPrecedence: 0xeb68,
} as const;

/** 组件 props：码位 + 可选类名 */
export type ExplorerCodiconProps = {
	/** codicon 码位（取 CodiconCode） */
	code: number;
	/** 附加类名 */
	className?: string;
};

/**
 * codicon 字形渲染。
 * @param p code/className
 */
export function ExplorerCodicon({ code, className }: ExplorerCodiconProps) {
	return (
		<Glyph className={className} aria-hidden>
			{String.fromCharCode(code)}
		</Glyph>
	);
}
