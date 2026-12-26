/**
 * 输入框粘贴清洗测试：
 * 外部富文本（网页/文档，带背景与内联样式）粘贴只落纯文本，多行按 <br> 还原，并回读同步 segments；
 * 剪贴板带文件时仍走附件通道，不落文本。
 */
import { useRef, useState } from 'react';
import { fireEvent, render } from '@testing-library/react';
import { ComposerRichInput } from '../../../../../../../agent-chat/src/components/panel/ComposerRichInput';
import type { ComposerSegment, PersistedComposerAttachment } from '../../../../../../../agent-chat/src/utils/composerSegments';

// info 文件图标模块依赖 react-dom/server（当前测试环境缺 MessageChannel），与粘贴清洗契约无关，替换为占位
jest.mock('../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: () => null,
	fileTypeIconHtmlForRelPath: () => '',
	isRasterImageRelPath: () => false,
}));

/** 构造最小剪贴板桩（仅实现 ComposerRichInput 读取的 getData / files / types） */
function makeClipboard(map: Record<string, string>, files: File[] = []) {
	return {
		types: [...Object.keys(map), ...(files.length > 0 ? ['Files'] : [])],
		files,
		getData: (type: string) => map[type] ?? '',
	};
}

type RenderOptions = {
	/** 附件通道（粘贴图片/文件时调用） */
	attachFiles?: (files: File[]) => Promise<PersistedComposerAttachment[]>;
};

/** 受控包装：ComposerRichInput 需要外部 ref 与 segments 状态 */
function renderComposer(opts: RenderOptions = {}) {
	const onSegmentsChange = jest.fn();
	const onRichInput = jest.fn();
	const onInputHeight = jest.fn();

	function Harness() {
		const innerRef = useRef<HTMLDivElement | null>(null);
		const [segments, setSegments] = useState<ComposerSegment[]>([]);
		return (
			<ComposerRichInput
				segments={segments}
				onSegmentsChange={(next) => {
					onSegmentsChange(next);
					setSegments(next);
				}}
				onFilePreview={() => undefined}
				onComposerAttachFiles={opts.attachFiles}
				onRichInput={onRichInput}
				onRichSelect={() => undefined}
				onKeyDown={() => undefined}
				onInputHeight={onInputHeight}
				innerRef={innerRef}
			/>
		);
	}

	const utils = render(<Harness />);
	const root = utils.container.querySelector('.ref-composer-rich-input') as HTMLDivElement;
	return { ...utils, root, onSegmentsChange, onRichInput, onInputHeight };
}

/** 最近一次 segments 回调里的纯文本拼接结果 */
function lastPlainText(onSegmentsChange: jest.Mock): string {
	const calls = onSegmentsChange.mock.calls;
	const segs = (calls[calls.length - 1]?.[0] ?? []) as ComposerSegment[];
	return segs.map((s) => (s.kind === 'text' ? s.text : '')).join('');
}

/** 富文本粘贴：只取 text/plain，不残留来源元素（背景/内联样式） */
it('粘贴带内联样式的富文本只落纯文本', () => {
	const { root, onSegmentsChange } = renderComposer();
	fireEvent.paste(root, {
		clipboardData: makeClipboard({
			'text/plain': '纯文本内容',
			'text/html': '<span style="background:#fff000;color:red;font-size:22px">纯文本内容</span>',
		}),
	});
	expect(root.textContent).toBe('纯文本内容');
	expect(root.querySelectorAll('*')).toHaveLength(0);
	expect(lastPlainText(onSegmentsChange)).toBe('纯文本内容');
});

/** 多行粘贴：换行落成 <br>，回读仍是换行文本 */
it('多行粘贴按换行还原', () => {
	const { root, onSegmentsChange } = renderComposer();
	fireEvent.paste(root, {
		clipboardData: makeClipboard({ 'text/plain': '第一行\n第二行' }),
	});
	expect(root.querySelectorAll('br')).toHaveLength(1);
	expect(lastPlainText(onSegmentsChange)).toBe('第一行\n第二行');
});

/** 静态提及 token 粘贴：还原为视觉 tag，回读 wire 仍为 @token */
it('粘贴静态提及 token 还原为 tag', () => {
	const { root, onSegmentsChange } = renderComposer();
	fireEvent.paste(root, {
		clipboardData: makeClipboard({ 'text/plain': '@Branch 看下' }),
	});
	expect(root.querySelectorAll('.ref-inline-static-tag')).toHaveLength(1);
	expect(root.textContent).toBe('Branch 看下');
	expect(lastPlainText(onSegmentsChange)).toBe('@Branch 看下');
});

/** 仅有 HTML 的剪贴板：剥离标签并保留块级换行，不带尾部空行 */
it('仅 HTML 剪贴板时剥离标签保留块级换行', () => {
	const { root, onSegmentsChange } = renderComposer();
	fireEvent.paste(root, {
		clipboardData: makeClipboard({
			'text/html': '<div style="background:#fff">第一行</div><div>第二行</div>',
		}),
	});
	expect(lastPlainText(onSegmentsChange)).toBe('第一行\n第二行');
	expect(root.querySelectorAll('*')).toHaveLength(1);
	expect(root.querySelector('br')).not.toBeNull();
});

/** 剪贴板含文件：走附件通道，不落文本 */
it('粘贴文件走附件通道且不落文本', () => {
	const attachFiles = jest.fn(async () => [] as PersistedComposerAttachment[]);
	const { root, onSegmentsChange } = renderComposer({ attachFiles });
	fireEvent.paste(root, {
		clipboardData: makeClipboard({ 'text/plain': 'a.png' }, [new File(['abc'], 'a.png', { type: 'image/png' })]),
	});
	expect(attachFiles).toHaveBeenCalledTimes(1);
	expect(onSegmentsChange).not.toHaveBeenCalled();
	expect(root.textContent).toBe('');
});

it('大段多行文本粘贴转粘贴附件 chip，不把全文塞进输入框', () => {
	const big = Array.from({ length: 200 }, (_, i) => `draft line ${i} ` + 'x'.repeat(80)).join('\n');
	const { root, onSegmentsChange } = renderComposer();
	fireEvent.paste(root, {
		clipboardData: makeClipboard({ 'text/plain': big }),
	});
	const chip = root.querySelector('.ref-inline-paste-chip') as HTMLElement | null;
	expect(chip).not.toBeNull();
	expect(root.textContent).not.toContain('draft line 0');
	const last = (onSegmentsChange.mock.calls[onSegmentsChange.mock.calls.length - 1]?.[0] ?? []) as ComposerSegment[];
	expect(last).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'paste', text: big })]));
});
