/**
 * 富文本输入框「复制」完整性测试：
 * chip（文件/技能/slash/知识库）为 contenteditable=false 元素，原生复制会丢引用 token；
 * 复制拦截应把选区还原为 wire 文本（`@路径` / `./skill` / `/command`），保证全选/部分选择都完整。
 */
import { useRef, useState } from 'react';
import { fireEvent, render } from '@testing-library/react';
import { ComposerRichInput } from '../../../../../../../agent-chat/src/components/panel/ComposerRichInput';
import type { ComposerSegment } from '../../../../../../../agent-chat/src/utils/composerSegments';

// info 文件图标模块依赖 react-dom/server（当前测试环境缺 MessageChannel），与复制契约无关，替换为占位
jest.mock('../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: () => null,
	fileTypeIconHtmlForRelPath: () => '',
	isRasterImageRelPath: () => false,
}));

/** 受控包装：需要外部 ref 与 segments 初值 */
function renderComposer(initial: ComposerSegment[]) {
	function Harness() {
		const innerRef = useRef<HTMLDivElement | null>(null);
		const [segments, setSegments] = useState<ComposerSegment[]>(initial);
		return (
			<ComposerRichInput
				segments={segments}
				onSegmentsChange={setSegments}
				onFilePreview={() => undefined}
				onRichInput={() => undefined}
				onRichSelect={() => undefined}
				onKeyDown={() => undefined}
				onInputHeight={() => undefined}
				innerRef={innerRef}
			/>
		);
	}
	const utils = render(<Harness />);
	const root = utils.container.querySelector('.ref-composer-rich-input') as HTMLDivElement;
	return { ...utils, root };
}

/** 在 root 上派发一次 copy 事件并捕获 text/plain（collapsed=true 时为空选区） */
function dispatchCopy(root: HTMLElement, collapsed = false): string {
	const range = document.createRange();
	range.selectNodeContents(root);
	if (collapsed) {
		range.collapse(true);
	}
	const sel = window.getSelection() as Selection;
	sel.removeAllRanges();
	sel.addRange(range);
	let captured = '';
	const setData = jest.fn((type: string, value: string) => {
		if (type === 'text/plain') {
			captured = value;
		}
	});
	fireEvent.copy(root, { clipboardData: { setData } });
	return captured;
}

it('全选复制包含文件 chip 与技能 chip 的 wire 文本', () => {
	const { root } = renderComposer([
		{ id: 'f1', kind: 'file', path: 'src/a.ts' },
		{ id: 't1', kind: 'text', text: ' 看下 ' },
		{ id: 's1', kind: 'skill', slug: 'my-skill', name: 'My Skill' },
	]);
	const text = dispatchCopy(root);
	expect(text).toContain('@src/a.ts');
	expect(text).toContain('./my-skill');
	expect(text).toContain('看下');
});

it('slash 命令 chip 复制为 /命令 wire', () => {
	const { root } = renderComposer([
		{ id: 'c1', kind: 'command', command: 'create-skill' },
		{ id: 't1', kind: 'text', text: ' 干点活' },
	]);
	const text = dispatchCopy(root);
	expect(text).toContain('/create-skill');
	expect(text).toContain('干点活');
});

it('模型提及 chip 复制为 @model:<selector> wire（名称不混入）', () => {
	const { root } = renderComposer([
		{ id: 'm1', kind: 'model_mention', selector: 'gpt-4o', name: 'GPT-4o' },
		{ id: 't1', kind: 'text', text: ' 评审' },
	]);
	const text = dispatchCopy(root);
	expect(text).toContain('@model:gpt-4o');
	expect(text).toContain('评审');
	expect(text).not.toContain('GPT-4o');
});

it('静态提及 tag 复制不含 tag 文本（仅紧随 wire token）', () => {
	const { root } = renderComposer([
		{ id: 't1', kind: 'text', text: '@Branch ' },
		{ id: 't2', kind: 'text', text: '用分支上下文' },
	]);
	// info 静态 tag 是纯展示元素：wire 侧只承载文本 token，回读/复制不产出 tag 文本
	const text = dispatchCopy(root);
	expect(text).toContain('@Branch');
	expect(text).toContain('用分支上下文');
});

it('model_mention wire 回读（writeSegmentsToRoot 后 DOM 只读回显不丢 chip）', () => {
	const { root } = renderComposer([
		{ id: 'm1', kind: 'model_mention', selector: 'claude-x', name: 'Claude' },
	]);
	expect(root.querySelectorAll('.ref-inline-model-chip')).toHaveLength(1);
	expect(root.querySelector('.ref-inline-model-chip-label')?.textContent).toBe('Claude');
});

it('空选区（collapsed）不覆盖剪贴板', () => {
	const { root } = renderComposer([{ id: 'f1', kind: 'file', path: 'src/a.ts' }]);
	expect(dispatchCopy(root, true)).toBe('');
});
