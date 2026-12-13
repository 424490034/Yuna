// Markdown 渲染测试：正文文本、remark-gfm 接入、思考与工具卡注入
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import { Markdown } from '../Markdown';

// react-markdown 为纯 ESM 包，测试环境用轻量替身渲染正文文本并记录注入属性
jest.mock('react-markdown', () => {
	const actualReact = jest.requireActual<typeof import('react')>('react');
	return {
		__esModule: true,
		default: jest.fn((props: { children?: ReactNode }) =>
			actualReact.createElement('div', { 'data-testid': 'md-block' }, props.children),
		),
	};
});

// remark-gfm 插件替身：仅需存在，不参与真实解析
jest.mock('remark-gfm', () => ({ __esModule: true, default: () => undefined }));

/** 被 mock 的 markdown 组件 */
const markdownMock = ReactMarkdown as unknown as jest.Mock;

describe('Markdown', () => {
	it('渲染正文文本并使用共享根类名', () => {
		const { container } = render(<Markdown content={'一级标题\n\n正文段落'} />);
		expect(screen.getByTestId('md-block')).toHaveTextContent('一级标题');
		expect(container.querySelector('.ref-md-root')).not.toBeNull();
	});

	it('接入 remark-gfm 与元素映射', () => {
		render(<Markdown content={'| a | b |'} />);
		const props = markdownMock.mock.calls[markdownMock.mock.calls.length - 1][0] as {
			remarkPlugins?: unknown[];
			components?: Record<string, unknown>;
		};
		expect(props.remarkPlugins).toHaveLength(1);
		expect(props.components?.a).toBeDefined();
		expect(props.components?.table).toBeDefined();
	});

	it('未注入渲染器时不渲染思考块与工具卡', () => {
		render(
			<Markdown
				content=""
				parts={[
					{ kind: 'thinking', content: '隐去内容' },
					{ kind: 'tool-group', steps: [{ id: 's1', title: '读取文件', status: 'done' }] },
				]}
			/>,
		);
		expect(screen.queryByText('隐去内容')).toBeNull();
		expect(screen.queryByText('读取文件')).toBeNull();
	});

	it('注入渲染器时渲染思考块与工具卡', () => {
		render(
			<Markdown
				content=""
				parts={[
					{ kind: 'thinking', content: '思考细节' },
					{ kind: 'tool-group', steps: [{ id: 's1', title: '写入文件', status: 'running' }] },
				]}
				renderThinking={(part) => <div data-testid="custom-thinking">{part.content}</div>}
				renderToolCard={(group) => (
					<div data-testid="custom-tool">{group.steps.map((step) => step.title).join(',')}</div>
				)}
			/>,
		);
		expect(screen.getByTestId('custom-thinking')).toHaveTextContent('思考细节');
		expect(screen.getByTestId('custom-tool')).toHaveTextContent('写入文件');
	});
});
