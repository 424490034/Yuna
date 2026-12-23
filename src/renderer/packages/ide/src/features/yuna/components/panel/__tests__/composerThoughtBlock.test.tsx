/**
 * 壳外思考块收起回归：
 * 流式阶段从 expanded 再次点击「思考用时」应完全收起为 collapsed 单行，而不是退回 preview。
 */
import type { ReactNode } from 'react';
import { fireEvent, render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { ComposerThoughtBlock } from '../../../../../../../agent-chat/src/components/panel/ComposerThoughtBlock';

// info Jest（CJS）下不解析 ESM 包，替换 markdown 渲染器为纯文本容器保留文案断言
jest.mock('react-markdown', () => ({
	__esModule: true,
	default: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
jest.mock('remark-gfm', () => ({ __esModule: true, default: () => undefined }));

describe('ComposerThoughtBlock: 思考用时展开后可收起', () => {
	it('默认 preview → 点击 expanded → 再点击 collapsed', () => {
		const { container } = render(
			<I18nProvider>
				<ComposerThoughtBlock
					phase="streaming"
					elapsedSeconds={2}
					streamingThinking="正在思考完整方案"
				/>
			</I18nProvider>,
		);
		const block = container.querySelector<HTMLElement>('.ref-thought-block');
		const head = container.querySelector<HTMLButtonElement>('.ref-thought-head');
		expect(block?.getAttribute('data-state')).toBe('preview');

		fireEvent.click(head!);
		expect(block?.getAttribute('data-state')).toBe('expanded');

		fireEvent.click(head!);
		expect(block?.getAttribute('data-state')).toBe('collapsed');
		expect(head?.getAttribute('aria-expanded')).toBe('false');

		// 收起后再次点击可重新展开
		fireEvent.click(head!);
		expect(block?.getAttribute('data-state')).toBe('expanded');
	});
});
