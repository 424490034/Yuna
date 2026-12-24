/**
 * 共享消息组件测试：UserMessageBubble（user 气泡同口径渲染）与 AssistantMessageBody（assistant 正文外壳）
 * 契约：主对话与侧边对话必须渲染出同一套类名与 chips（ref-msg-user / ref-msg-assistant-body）
 */
import { fireEvent, render } from '@testing-library/react';
import { AssistantMessageBody } from '../../../../../../../agent-chat/src/components/conversation-shared/AssistantMessageBody';
import { UserMessageBubble } from '../../../../../../../agent-chat/src/components/conversation-shared/UserMessageBubble';

// info 文件图标模块依赖 react-dom/server（当前测试环境缺 MessageChannel），与契约无关，替换为占位
jest.mock('../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: () => null,
	isRasterImageRelPath: () => false,
	fileTypeIconHtmlForRelPath: () => '',
}));

/** 纯文本 content：渲染 ref-msg-user 按钮 + 文本段 */
it('UserMessageBubble 纯文本渲染按钮外壳与文本', () => {
	const { getByRole, getByText } = render(
		<UserMessageBubble content="你好" onFileClick={() => undefined} />,
	);
	expect(getByRole('button')).toHaveClass('ref-msg-user');
	expect(getByText('你好')).toBeInTheDocument();
});

/** wire 文本含文件引用：还原文件 chip，点击触发 onFileClick（携带路径） */
it('UserMessageBubble 文件引用还原 chip 并回调 onFileClick', () => {
	const onFileClick = jest.fn();
	const wire = '@docs/a.ts 帮我看下';
	const { container } = render(
		<UserMessageBubble content={wire} onFileClick={onFileClick} />,
	);
	const chip = container.querySelector('.ref-inline-file-chip');
	expect(chip).not.toBeNull();
	expect(chip?.textContent).toContain('a.ts');
	fireEvent.click(chip as HTMLElement);
	expect(onFileClick).toHaveBeenCalledWith('docs/a.ts', undefined);
});

/** title/onClick 透传：点击气泡回调 onClick */
it('UserMessageBubble 透传 title/onClick', () => {
	const onClick = jest.fn();
	const { getByRole } = render(
		<UserMessageBubble content="hi" onFileClick={() => undefined} title="提示" onClick={onClick} />,
	);
	const btn = getByRole('button');
	expect(btn).toHaveAttribute('title', '提示');
	fireEvent.click(btn);
	expect(onClick).toHaveBeenCalledTimes(1);
});

/** disabled 透传：按钮禁用且不触发 onClick */
it('UserMessageBubble disabled 时禁用点击', () => {
	const onClick = jest.fn();
	const { getByRole } = render(
		<UserMessageBubble content="hi" onFileClick={() => undefined} disabled onClick={onClick} />,
	);
	expect(getByRole('button')).toBeDisabled();
	fireEvent.click(getByRole('button'));
	expect(onClick).not.toHaveBeenCalled();
});

/** parts 结构化消息：优先走 partsToSegments（知识库引用 chip 回显） */
it('UserMessageBubble parts 结构化消息渲染知识库 chip', () => {
	const { container } = render(
		<UserMessageBubble
			content=""
			parts={[{ kind: 'knowledge_base_ref', baseId: 7, name: '产品知识库' }, { kind: 'text', text: '查一下' }]}
			onFileClick={() => undefined}
		/>,
	);
	expect(container.querySelector('.ref-inline-kb-base-chip--readonly')).not.toBeNull();
	expect(container.textContent).toBe('产品知识库查一下');
});

/** AssistantMessageBody：统一外壳类 */
it('AssistantMessageBody 输出统一外壳类', () => {
	const { container } = render(<AssistantMessageBody>正文</AssistantMessageBody>);
	expect(container.firstChild).toHaveClass('ref-msg-assistant-body');
	expect(container.firstChild).not.toHaveClass('ref-msg-assistant-body--lazy');
	expect(container.textContent).toBe('正文');
});
