// info P10 斜杠菜单验收：子命令可见可选，中文输入法组合期间按键不被菜单消费
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { I18nProvider } from '../../../i18n/I18nContext';
import { shouldIgnoreComposerKeyForIme } from '../../../utils/composerImeGuard';
import type { ComposerCommandMenuRow, SubcommandMenuRow } from '../../../utils/composerSlashCommands';
import type { CaretRectSnapshot } from '../../../utils/caretRectSnapshot';
import { ComposerSlashMenu } from '../ComposerSlashMenu';

// info jsdom 未内置 DOMRect，补最小实现供弹层布局计算使用
if (typeof globalThis.DOMRect === 'undefined') {
	class DomRectPolyfill {
		/** 左上角 x */
		readonly x: number;
		/** 左上角 y */
		readonly y: number;
		/** 宽度 */
		readonly width: number;
		/** 高度 */
		readonly height: number;

		constructor(x = 0, y = 0, width = 0, height = 0) {
			this.x = x;
			this.y = y;
			this.width = width;
			this.height = height;
		}

		/** 左边界 */
		get left(): number {
			return this.x;
		}

		/** 上边界 */
		get top(): number {
			return this.y;
		}

		/** 右边界 */
		get right(): number {
			return this.x + this.width;
		}

		/** 下边界 */
		get bottom(): number {
			return this.y + this.height;
		}
	}
	(globalThis as { DOMRect?: typeof DOMRect }).DOMRect =
		DomRectPolyfill as unknown as typeof DOMRect;
}

// info jsdom 未实现 scrollIntoView，补空实现供高亮滚动跟随
if (typeof HTMLElement.prototype.scrollIntoView !== 'function') {
	(HTMLElement.prototype as { scrollIntoView?: () => void }).scrollIntoView = () => undefined;
}

/** 光标定位快照 */
const CARET: CaretRectSnapshot = { left: 40, top: 40, right: 40, bottom: 60, width: 0, height: 20 };

/** 子命令行 */
const SUBCOMMAND: SubcommandMenuRow = {
	name: 'pause',
	description: '暂停目标',
	usage: '/goal pause',
	insertText: '/goal pause ',
};

/** 展示行：分组标题 + 命令 + 子命令 */
const ROWS: ComposerCommandMenuRow[] = [
	{ kind: 'header', id: 'header-commands', label: '命令' },
	{
		kind: 'command',
		row: {
			id: 'goal',
			name: 'goal',
			label: '/goal',
			description: '目标管理',
			inlineHint: '子命令',
			insert: { type: 'chip', chip: 'goal' },
			source: 'builtin',
		},
	},
	{ kind: 'subcommand', row: SUBCOMMAND },
];

/** 渲染菜单 */
function renderMenu(onSelect: jest.Mock): void {
	render(
		<I18nProvider>
			<ComposerSlashMenu
				open
				query="goal"
				rows={ROWS}
				highlightIndex={1}
				caretRect={CARET}
				onHighlight={jest.fn()}
				onSelect={onSelect}
				onClose={jest.fn()}
			/>
		</I18nProvider>,
	);
}

describe('P10 ComposerSlashMenu 子命令', () => {
	it('子命令展示用法并可作为独立可执行行选中', () => {
		const onSelect = jest.fn();
		renderMenu(onSelect);
		const subcommand = screen.getByTitle('暂停目标');
		expect(subcommand).toHaveTextContent('/pause');
		expect(subcommand).toHaveTextContent('/goal pause');
		expect(subcommand).toHaveAttribute('data-slash-menu-idx', '1');
		expect(subcommand).toHaveAttribute('aria-selected', 'true');
		fireEvent.click(subcommand);
		expect(onSelect).toHaveBeenCalledWith({ kind: 'subcommand', row: SUBCOMMAND });
	});

	it('标题不占键盘序号，悬停高亮按可执行行回传', () => {
		const onHighlight = jest.fn();
		render(
			<I18nProvider>
				<ComposerSlashMenu
					open
					query="goal"
					rows={ROWS}
					highlightIndex={0}
					caretRect={CARET}
					onHighlight={onHighlight}
					onSelect={jest.fn()}
					onClose={jest.fn()}
				/>
			</I18nProvider>,
		);
		const command = screen.getByTitle('目标管理');
		fireEvent.mouseEnter(command);
		expect(onHighlight).toHaveBeenCalledWith(0);
	});
});

/** 组合输入按键保护的最小输入框 */
function ImeHarness({ onEnter }: { onEnter: () => void }): React.ReactElement {
	return (
		<textarea
			data-testid="ime-input"
			onKeyDown={(event) => {
				if (shouldIgnoreComposerKeyForIme(event)) {
					return;
				}
				if (event.key === 'Enter') {
					onEnter();
				}
			}}
		/>
	);
}

describe('P10 中文输入法组合期间按键保护', () => {
	it('组合中的 Enter 不触发提交，组合结束后的 Enter 正常提交', () => {
		const onEnter = jest.fn();
		render(<ImeHarness onEnter={onEnter} />);
		const input = screen.getByTestId('ime-input');

		const composing = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true });
		input.dispatchEvent(composing);
		expect(onEnter).not.toHaveBeenCalled();

		const legacyComposing = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
		Object.defineProperty(legacyComposing, 'keyCode', { value: 229 });
		input.dispatchEvent(legacyComposing);
		expect(onEnter).not.toHaveBeenCalled();

		fireEvent.keyDown(input, { key: 'Enter' });
		expect(onEnter).toHaveBeenCalledTimes(1);
	});
});
