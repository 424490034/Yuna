/**
 * 思考视图切换测试：
 * 完成态默认仅 prose 且可切回完整思考，流式阶段不影响正文，无过滤内容时不提供切换。
 */
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../agent-chat/src/i18n/I18nContext';
import { ThinkingProseToggle } from '../../../../../../agent-chat/src/components/panel/ThinkingProseToggle';
import { useThinkingProseView } from '../../../../../../agent-chat/src/components/panel/useThinkingProseView';

/** 含围栏代码、可被过滤的思考文本 */
const FILTERED_TEXT = '分析一下。\n\n```ts\nconst a = 1;\n```';

/** 纯自然语言、无需过滤的思考文本 */
const PLAIN_TEXT = '只是普通段落。';

describe('useThinkingProseView', () => {
	it('完成态默认仅 prose，且可切换回完整思考', () => {
		const { result } = renderHook(() =>
			useThinkingProseView({ phase: 'done', fullText: FILTERED_TEXT })
		);
		expect(result.current.proseOnly).toBe(true);
		expect(result.current.canToggle).toBe(true);
		expect(result.current.body).toBe('分析一下。');

		act(() => {
			result.current.toggleProseOnly();
		});
		expect(result.current.proseOnly).toBe(false);
		expect(result.current.body).toBe(FILTERED_TEXT);
	});

	it('流式阶段不启用 prose 过滤', () => {
		const { result } = renderHook(() =>
			useThinkingProseView({ phase: 'streaming', fullText: FILTERED_TEXT })
		);
		expect(result.current.body).toBe(FILTERED_TEXT);
		expect(result.current.canToggle).toBe(false);
	});

	it('无过滤内容时不提供切换', () => {
		const { result } = renderHook(() =>
			useThinkingProseView({ phase: 'done', fullText: PLAIN_TEXT })
		);
		expect(result.current.body).toBe(PLAIN_TEXT);
		expect(result.current.canToggle).toBe(false);
	});
});

describe('ThinkingProseToggle', () => {
	it('仅 prose 时展示完整思考提示并触发切换', () => {
		const onToggle = jest.fn();
		render(
			<I18nProvider>
				<ThinkingProseToggle proseOnly onToggle={onToggle} />
			</I18nProvider>
		);
		const button = screen.getByRole('button', { name: '显示完整思考' });
		expect(button).toHaveAttribute('title', '显示完整思考');
		fireEvent.click(button);
		expect(onToggle).toHaveBeenCalledTimes(1);
	});

	it('完整模式展示仅 prose 提示', () => {
		render(
			<I18nProvider>
				<ThinkingProseToggle proseOnly={false} onToggle={jest.fn()} />
			</I18nProvider>
		);
		expect(screen.getByRole('button', { name: '仅显示 prose' })).toHaveAttribute(
			'title',
			'仅显示 prose'
		);
	});
});
