/**
 * ComposerAtMenu.test — @ 菜单分类分组渲染测试（H1）。
 * 覆盖：模型/角色分类分组标题渲染 / 角色行 i18n 显示名 / 行下标与键盘导航按下标定位 / 无分类项不分组。
 */
import { fireEvent, render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import type { AtMenuItem } from '../../../../../../../agent-chat/src/utils/composerAtMention';
import type { CaretRectSnapshot } from '../../../../../../../agent-chat/src/utils/caretRectSnapshot';
import { ComposerAtMenu } from '../../../../../../../agent-chat/src/components/menus/ComposerAtMenu';

// info 菜单高度测算是 ESM 排版依赖（jsdom 不可用），分组渲染测试以固定估算值替身
jest.mock('../../../../../../../agent-chat/src/utils/pretextLayout', () => ({
	estimateAtMenuContentHeightPx: () => 200,
}));

// info 文件图标模块依赖 react-dom/server（jsdom 下产生悬挂句柄），与分组渲染契约无关，替换为占位
jest.mock('../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: () => null,
}));

/** jsdom 未实现 DOMRect，@ 菜单定位所需的最小补齐（组件仅消费 left/top/width/height） */
class TestDomRect {
	/** 横坐标 */
	x: number;
	/** 纵坐标 */
	y: number;
	/** 宽 */
	width: number;
	/** 高 */
	height: number;

	/** 构造快照矩形（缺省 0，与 DOMRect 构造签名一致） */
	constructor(x: number = 0, y: number = 0, width: number = 0, height: number = 0) {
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

	/** 静态构造（补齐 DOMRect 类型面，组件未消费） */
	static fromRect(other?: { x?: number; y?: number; width?: number; height?: number }): TestDomRect {
		return new TestDomRect(other?.x ?? 0, other?.y ?? 0, other?.width ?? 0, other?.height ?? 0);
	}

	/** 序列化占位（补齐 DOMRect 类型面，组件未消费） */
	toJSON(): { x: number; y: number; width: number; height: number } {
		return { x: this.x, y: this.y, width: this.width, height: this.height };
	}
}

// info 挂到全局（仅测试环境；已实现时不动）
const globalWithDomRect = globalThis as typeof globalThis & { DOMRect?: unknown };
if (!globalWithDomRect.DOMRect) {
	globalWithDomRect.DOMRect = TestDomRect;
}

// info jsdom 未实现 scrollIntoView（菜单高亮行滚入可视区域），测试环境补空实现
if (!Element.prototype.scrollIntoView) {
	Element.prototype.scrollIntoView = () => {};
}

/** 光标矩形快照（菜单定位输入） */
const CARET: CaretRectSnapshot = { left: 10, top: 10, right: 20, bottom: 30, width: 10, height: 20 };

/** 基线条目：文件行 + 模型两项 + 角色一项 + 静态项（覆盖分组边界） */
function makeItems(): AtMenuItem[] {
	return [
		{ id: 'ws:src/a.ts', label: 'a.ts', subtitle: 'src/a.ts', insertText: '@src/a.ts', icon: 'file' },
		{
			id: 'model:gpt-4o',
			label: 'GPT-4o',
			subtitle: '@model:gpt-4o',
			insertText: '@model:gpt-4o',
			icon: 'model',
			category: 'model',
		},
		{
			id: 'model:claude',
			label: 'Claude',
			subtitle: '@model:claude',
			insertText: '@model:claude',
			icon: 'model',
			category: 'model',
		},
		{
			id: 'role:judge',
			label: 'judge',
			subtitle: '@model:judge-model',
			insertText: '@model:judge-model',
			icon: 'model',
			category: 'role',
		},
		{ id: 'branch', label: 'Branch', subtitle: '分支上下文', insertText: '@Branch', icon: 'branch' },
	];
}

/** 渲染菜单（包 i18n Provider，高亮首行；菜单经 portal 挂到 document.body，用 baseElement 查询） */
function renderMenu(items: AtMenuItem[], highlightIndex = 0) {
	return render(
		<I18nProvider>
			<ComposerAtMenu
				open
				items={items}
				highlightIndex={highlightIndex}
				caretRect={CARET}
				onHighlight={() => {}}
				onSelect={() => {}}
				onClose={() => {}}
			/>
		</I18nProvider>,
	);
}

describe('ComposerAtMenu（分类分组渲染 H1）', () => {
	it('模型与角色分类前渲染分组标题', () => {
		const { baseElement } = renderMenu(makeItems());
		const heads = Array.from(baseElement.querySelectorAll('.ref-slash-menu-section-head'));
		expect(heads.map((h) => h.textContent)).toEqual(['模型', '辅助角色']);
	});

	it('分组标题位置正确（文件行不分组，标题先于首个分类行）', () => {
		const { baseElement } = renderMenu(makeItems());
		const children = Array.from(baseElement.querySelector('.ref-at-menu')?.children ?? []);
		const texts = children.map((el) => el.textContent ?? '');
		// info 顺序：文件行 → 模型标题 → 模型行×2 → 角色标题 → 角色行 → 静态行
		expect(texts[0]).toContain('a.ts');
		expect(texts[1]).toBe('模型');
		expect(texts[2]).toContain('GPT-4o');
		expect(texts[4]).toBe('辅助角色');
		expect(texts[5]).toContain('judge');
		expect(texts[6]).toContain('Branch');
	});

	it('角色行显示 i18n 中文显示名而非原始 key', () => {
		const { baseElement } = renderMenu(makeItems());
		const labels = Array.from(baseElement.querySelectorAll('.ref-at-menu-row-label'));
		expect(labels.map((el) => el.textContent)).toContain('续跑判定');
		expect(labels.map((el) => el.textContent)).not.toContain('judge');
	});

	it('行下标与扁平列表一一对应（键盘导航高亮不受分组影响）', () => {
		const { baseElement } = renderMenu(makeItems(), 3);
		const rows = Array.from(baseElement.querySelectorAll<HTMLButtonElement>('[data-at-menu-idx]'));
		expect(rows.map((r) => r.dataset.atMenuIdx)).toEqual(['0', '1', '2', '3', '4']);
		const active = baseElement.querySelector('.ref-at-menu-row.is-active');
		expect(active?.getAttribute('data-at-menu-idx')).toBe('3');
	});

	it('无分类项时不渲染分组标题', () => {
		const items: AtMenuItem[] = [
			{ id: 'branch', label: 'Branch', subtitle: '分支上下文', insertText: '@Branch', icon: 'branch' },
			{ id: 'ws:src/a.ts', label: 'a.ts', subtitle: 'src/a.ts', insertText: '@src/a.ts', icon: 'file' },
		];
		const { baseElement } = renderMenu(items);
		expect(baseElement.querySelector('.ref-slash-menu-section-head')).toBeNull();
		expect(baseElement.querySelectorAll('.ref-at-menu-row')).toHaveLength(2);
	});

	it('带 submenu 标记的入口行渲染行尾展开箭头', () => {
		const items: AtMenuItem[] = [
			{ id: 'models', label: '模型', subtitle: '选择模型', insertText: '@model', icon: 'model', submenu: true },
			{ id: 'branch', label: 'Branch', subtitle: '分支上下文', insertText: '@Branch', icon: 'branch' },
		];
		const { baseElement } = renderMenu(items);
		const chevs = baseElement.querySelectorAll('.ref-at-menu-chev');
		expect(chevs).toHaveLength(1);
	});

	it('文件树禁用根行置灰且点击不触发选择', () => {
		const onSelect = jest.fn();
		const items: AtMenuItem[] = [
			{
				id: 'wsroot:D:/missing',
				label: '失联项目',
				subtitle: '目录不可达',
				insertText: '@失联项目',
				icon: 'folder',
				disabled: true,
				fileNode: { kind: 'root', rootKey: 'D:/missing', rel: '' },
			},
		];
		const { baseElement } = render(
			<I18nProvider>
				<ComposerAtMenu
					open
					items={items}
					highlightIndex={0}
					caretRect={CARET}
					onHighlight={() => {}}
					onSelect={onSelect}
					onClose={() => {}}
				/>
			</I18nProvider>
		);
		const row = baseElement.querySelector<HTMLButtonElement>('[data-at-menu-idx="0"]')!;
		expect(row.classList.contains('is-disabled')).toBe(true);
		fireEvent.click(row);
		expect(onSelect).not.toHaveBeenCalled();
		expect(baseElement.querySelector('.ref-at-menu-chev')).toBeNull();
	});
});
