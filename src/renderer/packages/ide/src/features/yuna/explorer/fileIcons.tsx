/**
 * fileIcons — 资源管理器行图标（Seti 文件字模 + codicon 目录/箭头字模）：
 * 文件图标码位与颜色取 Seti 图标定义；目录与 twistie 用 codicon 字形，折叠态旋转 -90deg。
 */

import { createGlobalStyle, styled } from 'styled-components';
import codiconTtfUrl from '../../../assets/fonts/codicon.ttf';
import setiWoffUrl from '../../../assets/fonts/seti.woff';
import { SETI_DEFAULT_DEF, SETI_ICON_DEFS } from './fileIconsData';
import { matchFileIconDef, setiCharCode } from './fileIconsMatch';

/** codicon「文件夹」字形码位 */
const CODICON_FOLDER = 0xea83;
/** codicon「展开文件夹」字形码位 */
const CODICON_FOLDER_OPENED = 0xeaf7;
/** Seti 默认文件图标码位（映射未命中兜底） */
const SETI_FALLBACK_CHAR = 0xe023;

/** 图标字体注入（Seti/codicon @font-face；树容器渲染一次） */
export const ExplorerIconFonts = createGlobalStyle`
	@font-face {
		font-family: 'yuna-seti';
		font-display: block;
		font-style: normal;
		font-weight: normal;
		src: url(${setiWoffUrl}) format('woff');
	}
	@font-face {
		font-family: 'yuna-codicon';
		font-display: block;
		font-style: normal;
		font-weight: normal;
		src: url(${codiconTtfUrl}) format('truetype');
	}
`;

/** codicon 字形 span（16px 行内居中，目录图标用文件图标前景色） */
const CodiconGlyph = styled.span<{ open?: boolean }>`
	font-family: 'yuna-codicon';
	font-size: 16px;
	font-style: normal;
	font-weight: normal;
	line-height: 1;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	color: var(--void-fg-1);
	transform: ${(p) => (p.open ? 'none' : 'rotate(-90deg)')};
	transition: transform 0.1s linear;
`;

/** seti 文件字形 span（16px，颜色取图标定义标准色） */
const SetiGlyph = styled.span<{ color: string }>`
	font-family: 'yuna-seti';
	font-size: 16px;
	font-style: normal;
	font-weight: normal;
	line-height: 1;
	color: ${(p) => p.color};
`;

/** 目录 twistie 由 styles/vscodeExplorer.css 的 .monaco-tl-twistie::before 提供（codicon 字形） */

/**
 * 文件/目录类型图标：目录走 codicon folder 字形（展开态换 opened 字形），文件走 Seti 字模。
 * @param fileName 文件名（含扩展名）
 * @param isDirectory 是否目录
 * @param expanded 目录展开态（决定 folder/folder-opened 字形）
 */
export function ExplorerFileIcon({
	fileName,
	isDirectory,
	expanded = false,
}: {
	fileName: string;
	isDirectory: boolean;
	expanded?: boolean;
}) {
	if (isDirectory) {
		return (
			<CodiconGlyph aria-hidden open>
				{String.fromCharCode(expanded ? CODICON_FOLDER_OPENED : CODICON_FOLDER)}
			</CodiconGlyph>
		);
	}
	const def = matchFileIconDef(fileName) ?? SETI_ICON_DEFS[SETI_DEFAULT_DEF];
	const char = def ? setiCharCode(def.char) : SETI_FALLBACK_CHAR;
	const color = def?.color ?? 'var(--void-fg-0)';
	return (
		<SetiGlyph aria-hidden color={color}>
			{String.fromCharCode(char)}
		</SetiGlyph>
	);
}
