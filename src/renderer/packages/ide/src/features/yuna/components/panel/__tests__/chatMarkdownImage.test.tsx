/**
 * markdown 图片兜底契约：加载中保留固定占位，加载失败降级为可读芯片而非原生破图。
 */
import type { ComponentProps } from 'react';
import { fireEvent, render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ChatMarkdown } from '../../../../../../../agent-chat/src/components/panel/ChatMarkdown';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';

// info 测试环境关闭 DEV 分支，避免探针日志影响断言
jest.mock('../../../../../../../agent-chat/src/components/panel/devEnv', () => ({ isDevEnv: false }));
jest.mock('../../../../../../../agent-chat/src/utils/debugLog', () => ({ debugLog: () => undefined }));
// info react-markdown 在 Jest（CJS）下为 ESM 包，替换为最小实现：
// info 仅解析 markdown 图片语法并调用宿主注入的 img 渲染器，保留兜底契约断言
jest.mock('react-markdown', () => ({
	__esModule: true,
	default: ({ children, components }: { children?: unknown; components?: Record<string, unknown> }) => {
		const { createElement, Fragment } = jest.requireActual<typeof import('react')>('react');
		const text = String(children ?? '');
		const match = /!\[([^\]]*)\]\(([^)]+)\)/.exec(text);
		const Img = components?.img as ((props: Record<string, unknown>) => unknown) | undefined;
		if (match && Img) {
			return createElement(Fragment, null, createElement(Img as never, { src: match[2], alt: match[1] }));
		}
		return createElement('div', null, text);
	},
}));
jest.mock('remark-gfm', () => ({ __esModule: true, default: () => undefined }));
// info 工具/文件卡片与本用例无关，替换为空壳避免加载 ESM 依赖（如 @chenglou/pretext）
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentActivityGroup', () => ({ AgentActivityGroup: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentCommandCard', () => ({ AgentCommandCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/XdevToolCallCard', () => ({ XdevToolCallCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentDiffCard', () => ({ AgentDiffCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentStreamingFenceCard', () => ({ AgentStreamingFenceCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentEditCard', () => ({ AgentEditCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentResultCard', () => ({ AgentResultCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentToolCard', () => ({ AgentToolCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/debugCard/AgentDebugCard', () => ({ AgentDebugCard: () => null }));

/** 渲染 ChatMarkdown（统一包 I18nProvider） */
function renderMarkdown(props: Partial<ComponentProps<typeof ChatMarkdown>>) {
	return render(
		<I18nProvider>
			<ChatMarkdown content="" {...props} />
		</I18nProvider>,
	);
}

describe('ChatMarkdown 图片兜底', () => {
	it('markdown 图片被占位容器包裹，未加载完成前标记 is-loading', () => {
		const { container } = renderMarkdown({
			content: '![示意](https://127.0.0.1:1/missing.png)',
		});

		const wrapper = container.querySelector('.ref-md-image');
		expect(wrapper).not.toBeNull();
		expect(wrapper?.className).toContain('is-loading');

		const img = container.querySelector('.ref-md-image-el');
		expect(img).not.toBeNull();
		expect(img?.getAttribute('src')).toBe('https://127.0.0.1:1/missing.png');
		expect(img?.getAttribute('alt')).toBe('示意');
	});

	it('加载失败降级为芯片并保留 alt 文案', () => {
		const { container } = renderMarkdown({
			content: '![示意](https://127.0.0.1:1/missing.png)',
		});

		const img = container.querySelector('.ref-md-image-el') as HTMLImageElement | null;
		expect(img).not.toBeNull();
		fireEvent.error(img as HTMLImageElement);

		const chip = container.querySelector('.ref-md-image.is-error');
		expect(chip).not.toBeNull();
		expect(chip?.textContent).toContain('示意');
		// info 失败态不再保留原生 img 元素（避免破图）
		expect(container.querySelector('.ref-md-image-el')).toBeNull();
	});

	it('加载成功切换为完整展示并移除占位标记', () => {
		const { container } = renderMarkdown({
			content: '![示意](https://127.0.0.1:1/ok.png)',
		});

		const img = container.querySelector('.ref-md-image-el') as HTMLImageElement | null;
		fireEvent.load(img as HTMLImageElement);

		const wrapper = container.querySelector('.ref-md-image');
		expect(wrapper?.className).not.toContain('is-loading');
		expect(wrapper?.className).not.toContain('is-error');
	});
});
