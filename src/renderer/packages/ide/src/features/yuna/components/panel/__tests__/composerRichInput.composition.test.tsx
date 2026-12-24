/**
 * 富文本输入框组合输入隔离测试：
 * 组合期间不向宿主回写草稿、不触发浮层/高度同步；组合结束后统一回读。
 */
import { createRef } from 'react';
import { fireEvent, render } from '@testing-library/react';
import '@testing-library/jest-dom';

import { ComposerRichInput } from '../../../../../../../agent-chat/src/components/panel/ComposerRichInput';

/** 组合输入测试最小属性 */
function renderComposer() {
	const innerRef = createRef<HTMLDivElement>();
	const onSegmentsChange = jest.fn();
	const onRichInput = jest.fn();
	const onInputHeight = jest.fn();
	const view = render(
		<ComposerRichInput
			segments={[]}
			onSegmentsChange={onSegmentsChange}
			placeholder="输入"
			onFilePreview={jest.fn()}
			onRichInput={onRichInput}
			onRichSelect={jest.fn()}
			onKeyDown={jest.fn()}
			onInputHeight={onInputHeight}
			innerRef={innerRef}
		/>,
	);
	const input = view.container.querySelector('[contenteditable="true"]') as HTMLDivElement;
	return { innerRef, input, onSegmentsChange, onRichInput, onInputHeight };
}

describe('ComposerRichInput 组合输入隔离', () => {
	it('组合期间不触发宿主回写与浮层同步，组合结束后统一回读', async () => {
		const { input, onSegmentsChange, onRichInput, onInputHeight } = renderComposer();
		input.focus();

		fireEvent.compositionStart(input);
		input.textContent = '你好';
		fireEvent.input(input);

		expect(onSegmentsChange).not.toHaveBeenCalled();
		expect(onRichInput).not.toHaveBeenCalled();
		expect(onInputHeight).not.toHaveBeenCalled();

		fireEvent.compositionEnd(input);
		await Promise.resolve();

		expect(onSegmentsChange).toHaveBeenCalledTimes(1);
		const segments = onSegmentsChange.mock.calls[0][0] as Array<{ kind: string; text: string }>;
		expect(segments).toHaveLength(1);
		expect(segments[0]).toMatchObject({ kind: 'text', text: '你好' });
		expect(onRichInput).toHaveBeenCalledTimes(1);
		expect(onInputHeight).toHaveBeenCalledTimes(1);
	});

	it('非组合输入保持逐次回读与浮层同步', () => {
		const { input, onSegmentsChange, onRichInput, onInputHeight } = renderComposer();
		input.focus();

		input.textContent = 'abc';
		fireEvent.input(input);

		expect(onSegmentsChange).toHaveBeenCalledTimes(1);
		expect(onRichInput).toHaveBeenCalledTimes(1);
		expect(onInputHeight).toHaveBeenCalledTimes(1);
	});
});
