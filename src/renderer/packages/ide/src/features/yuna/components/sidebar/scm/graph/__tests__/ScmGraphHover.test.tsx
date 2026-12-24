/**
 * ScmGraphHover 测试：靠近视口底部的锚点应向上翻转并限制最大高度，避免浮框越过软件底部。
 */

import { render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../../agent-chat/src/i18n';
import { ScmGraphHover } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/graph/ScmGraphHover';
import type { GraphCommit } from '../../../../../../../../../agent-chat/src/types/scmGraph';

/** 构造提交桩 */
function makeCommit(): GraphCommit {
	return {
		hash: 'hash-1',
		parents: [],
		author: 'tester',
		date: 0,
		subject: 'subject',
		body: 'body',
		refs: [],
		isHead: false,
	};
}

/** 构造视口矩形 */
function makeRect(top: number): DOMRect {
	return {
		x: 100,
		y: top,
		top,
		left: 100,
		right: 300,
		bottom: top + 24,
		width: 200,
		height: 24,
		toJSON: () => ({}),
	} as DOMRect;
}

describe('ScmGraphHover 视口钳制', () => {
	// 固定视口高度，便于断言翻转位置
	const originalHeight = window.innerHeight;

	beforeEach(() => {
		Object.defineProperty(window, 'innerHeight', { configurable: true, value: 600 });
	});

	afterEach(() => {
		Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalHeight });
	});

	it('锚点贴近底部时向上翻转并限制最大高度', () => {
		render(
			<I18nProvider>
				<ScmGraphHover rect={makeRect(560)} commit={makeCommit()} />
			</I18nProvider>,
		);

		const tooltip = screen.getByRole('tooltip');
		expect(tooltip.style.top).toBe('432px');
		expect(tooltip.style.maxHeight).toBe('120px');
	});

	it('锚点上方空间充足时保持原位', () => {
		render(
			<I18nProvider>
				<ScmGraphHover rect={makeRect(100)} commit={makeCommit()} />
			</I18nProvider>,
		);

		const tooltip = screen.getByRole('tooltip');
		expect(tooltip.style.top).toBe('100px');
	});
});
