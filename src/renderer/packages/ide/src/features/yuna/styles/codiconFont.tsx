/**
 * codicon 字形字体全局注入：任意布局（agent/editor/独立窗口）均可使用 yuna-codicon 字模。
 */

import { createGlobalStyle } from 'styled-components';
import codiconTtfUrl from '../../../assets/fonts/codicon.ttf';

/** codicon 字体注入（应用根挂载一次，避免图标随资源管理器是否渲染而缺失） */
export const CodiconFontGlobal = createGlobalStyle`
	@font-face {
		font-family: 'yuna-codicon';
		font-display: block;
		font-style: normal;
		font-weight: normal;
		src: url(${codiconTtfUrl}) format('truetype');
	}
`;
