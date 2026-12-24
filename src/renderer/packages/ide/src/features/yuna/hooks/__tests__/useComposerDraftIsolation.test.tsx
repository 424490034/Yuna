/**
 * useComposerDraftIsolation：输入草稿下沉隔离
 *
 * 1. 连续按键只驱动输入区重渲染，宿主（全壳）按防抖窗口合并回流；
 * 2. 发送前 flush(true) 同步回流，宿主立即读到最新内容；
 * 3. 宿主外部修改（切换会话等）回显到本地草稿。
 */
import { act, render, screen } from '@testing-library/react';
import { useState } from 'react';
import {
	useComposerDraftIsolation,
	type ComposerDraftIsolationResult,
} from '../../../../../../agent-chat/src/hooks/useComposerDraftIsolation';
import { segmentsToWireText, type ComposerSegment } from '../../../../../../agent-chat/src/utils/composerSegments';

/** 构造单段文本输入 */
function textSegments(text: string): ComposerSegment[] {
	return text === '' ? [] : [{ id: 'seg-1', kind: 'text', text }];
}

/** 隔离结果外部引用（模拟输入框调用） */
type ApiRef = { current: ComposerDraftIsolationResult | null };

/** 宿主侧渲染计数（全壳探针） */
let shellRenders = 0;

/** 全壳探针：只在宿主状态回流时重渲染 */
function ShellProbe({ value }: { value: string }) {
	shellRenders += 1;
	return <span data-testid="shell-value">{value}</span>;
}

/** 输入区子组件：持有本地草稿，按键不触碰宿主 */
function ComposerChild({
	value,
	onCommit,
	apiRef,
}: {
	value: ComposerSegment[];
	onCommit: (next: ComposerSegment[]) => void;
	apiRef: ApiRef;
}) {
	const api = useComposerDraftIsolation({ value, onCommit });
	apiRef.current = api;
	return <span data-testid="draft-value">{segmentsToWireText(api.draft)}</span>;
}

/** 宿主：持有输入片段状态并渲染全壳探针与输入区 */
function Harness({ apiRef }: { apiRef: ApiRef }) {
	const [value, setValue] = useState<ComposerSegment[]>([]);
	const [external, setExternal] = useState<ComposerSegment[] | null>(null);
	const current = external ?? value;
	return (
		<div>
			<button type="button" onClick={() => setExternal(textSegments('外部草稿'))}>
				切换会话
			</button>
			<button type="button" onClick={() => setValue([])}>
				清空
			</button>
			<ShellProbe value={segmentsToWireText(current)} />
			<ComposerChild value={current} onCommit={setValue} apiRef={apiRef} />
		</div>
	);
}

describe('useComposerDraftIsolation', () => {
	beforeEach(() => {
		shellRenders = 0;
		jest.useFakeTimers();
	});

	afterEach(() => {
		jest.clearAllTimers();
		jest.useRealTimers();
	});

	it('连续按键只重渲染输入区，宿主按防抖窗口合并回流一次', () => {
		const apiRef: ApiRef = { current: null };
		render(<Harness apiRef={apiRef} />);
		expect(shellRenders).toBe(1);

		act(() => {
			apiRef.current?.setDraft(textSegments('中'));
		});
		act(() => {
			apiRef.current?.setDraft(textSegments('中文'));
		});
		act(() => {
			apiRef.current?.setDraft(textSegments('中文输'));
		});
		act(() => {
			apiRef.current?.setDraft(textSegments('中文输入'));
		});
		// info 四次按键：输入区即时更新，宿主仍未回流
		expect(screen.getByTestId('draft-value').textContent).toBe('中文输入');
		expect(screen.getByTestId('shell-value').textContent).toBe('');
		expect(shellRenders).toBe(1);

		act(() => {
			jest.advanceTimersByTime(120);
		});
		// info 防抖窗口结束：宿主只收到一次合并回流
		expect(screen.getByTestId('shell-value').textContent).toBe('中文输入');
		expect(shellRenders).toBe(2);
	});

	it('发送前 flush(true) 同步回流，宿主立即读到最新草稿', () => {
		const apiRef: ApiRef = { current: null };
		render(<Harness apiRef={apiRef} />);

		act(() => {
			apiRef.current?.setDraft(textSegments('待发送内容'));
		});
		expect(screen.getByTestId('shell-value').textContent).toBe('');

		act(() => {
			apiRef.current?.flush(true);
		});
		expect(screen.getByTestId('shell-value').textContent).toBe('待发送内容');
	});

	it('宿主外部修改（切换会话）回显到本地草稿', () => {
		const apiRef: ApiRef = { current: null };
		render(<Harness apiRef={apiRef} />);

		act(() => {
			screen.getByText('切换会话').click();
		});
		expect(screen.getByTestId('draft-value').textContent).toBe('外部草稿');
		expect(screen.getByTestId('shell-value').textContent).toBe('外部草稿');
	});
});
