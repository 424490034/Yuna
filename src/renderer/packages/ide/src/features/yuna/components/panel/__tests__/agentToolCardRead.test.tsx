/**
 * read 工具卡分流测试：Markdown 单元、图片尺寸、编号代码与缺字段回退。
 */
import { fireEvent, render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import type { ToolCallSegment } from '../../../../../../../agent-chat/src/utils/agentChatSegments';
import { AgentToolCard } from '../../../../../../../agent-chat/src/components/panel/AgentToolCard';

/** 媒体附件测试替身：只暴露宽高，避免触发预览 token */
jest.mock('../../../../../../../agent-chat/src/components/panel/media/AgentMediaAttachments', () => ({
	AgentMediaAttachments: (props: { width?: number; height?: number }) => (
		<div
			data-testid="media-attachments"
			data-width={props.width}
			data-height={props.height}
		/>
	),
}));

/** Markdown 单元测试替身：避免懒加载聊天渲染器 */
jest.mock('../../../../../../../agent-chat/src/components/panel/ReadMarkdownUnit', () => ({
	ReadMarkdownUnit: ({ content }: { content: string }) => (
		<div data-testid="read-markdown">{content}</div>
	),
}));

/** 构造 read 工具段 */
function makeReadSegment(overrides: Partial<ToolCallSegment> = {}): ToolCallSegment {
	return {
		type: 'tool_call',
		name: 'read',
		args: { path: 'src/index.ts' },
		result: '  1|const a = 1;',
		success: true,
		...overrides,
	};
}

/** 渲染工具卡并展开详情 */
function renderExpanded(segment: ToolCallSegment): HTMLElement {
	const utils = render(
		<I18nProvider>
			<AgentToolCard segment={segment} />
		</I18nProvider>,
	);
	const root = utils.container.querySelector<HTMLElement>('.ref-tool-card');
	if (!root) {
		throw new Error('工具卡根节点未渲染');
	}
	const header = root.querySelector<HTMLButtonElement>('.ref-tool-card-header');
	if (!header) {
		throw new Error('工具卡头未渲染');
	}
	fireEvent.click(header);
	return root;
}

it('read markdown 结果走 Markdown 单元并去掉行号', () => {
	const root = renderExpanded(
		makeReadSegment({
			args: { path: 'docs/guide.md' },
			result: '  1|# 标题\n  2|\n  3|正文',
		}),
	);
	const markdown = root.querySelector('[data-testid="read-markdown"]');
	expect(markdown?.textContent).toBe('# 标题\n\n正文');
});

it('read 图片结果走媒体附件并透出真实尺寸', () => {
	const root = renderExpanded(
		makeReadSegment({
			args: { path: 'shots/cover.png' },
			result: '图片 shots/cover.png（image/png）已加载到上下文中。',
			mediaPath: '/ws/shots/cover.png',
			displayTargets: ['shots/cover.png'],
			mediaWidth: 640,
			mediaHeight: 480,
		}),
	);
	const media = root.querySelector('[data-testid="media-attachments"]');
	expect(media?.getAttribute('data-width')).toBe('640');
	expect(media?.getAttribute('data-height')).toBe('480');
	expect(root.querySelector('.ref-tool-card-media-note')).not.toBeNull();
	expect(root.querySelector('[data-testid="read-markdown"]')).toBeNull();
});

it('read 普通源码保留编号代码行', () => {
	const root = renderExpanded(
		makeReadSegment({
			args: { path: 'src/index.ts' },
			result: '  1|const a = 1;\n  2|export default a;',
		}),
	);
	const resultPre = Array.from(root.querySelectorAll('.ref-tool-card-pre')).find((pre) =>
		pre.textContent?.includes('const a = 1'),
	);
	expect(resultPre?.textContent).toContain('  1|const a = 1;');
	expect(root.querySelector('[data-testid="read-markdown"]')).toBeNull();
});

it('声明图片但缺少媒体字段时回退编号代码', () => {
	const root = renderExpanded(
		makeReadSegment({
			args: { path: 'src/index.ts' },
			result: '  1|plain',
			readContentType: 'image/png',
		}),
	);
	expect(root.querySelector('[data-testid="read-markdown"]')).toBeNull();
	expect(root.querySelector('.ref-tool-card-media-note')).toBeNull();
	expect(root.textContent).toContain('  1|plain');
});

it('read 失败结果展示错误预览且不进入 Markdown 单元', () => {
	const utils = render(
		<I18nProvider>
			<AgentToolCard
				segment={makeReadSegment({
					args: { path: 'docs/guide.md' },
					result: '读取失败：文件不存在',
					success: false,
				})}
			/>
		</I18nProvider>,
	);
	const root = utils.container.querySelector<HTMLElement>('.ref-tool-card');
	expect(root?.querySelector('.ref-tool-card-error-preview')?.textContent).toBe(
		'读取失败：文件不存在',
	);
	expect(root?.querySelector('[data-testid="read-markdown"]')).toBeNull();
});
