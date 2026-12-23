/**
 * 已发送用户消息（历史回复顶部气泡）展示测试：
 * 历史消息的 parts 里带知识库（整库/文档）引用时，气泡必须回显只读引用 chip，而不是被丢弃只留文本。
 */
import { render } from '@testing-library/react';
import { UserMessageRich } from '../../../../../../../agent-chat/src/components/panel/UserMessageRich';
import { partsToSegments, type UserMessagePart } from '../../../../../../../agent-chat/src/utils/messageParts';

// info 文件图标模块依赖 react-dom/server（当前测试环境缺 MessageChannel），与回显契约无关，替换为占位
jest.mock('../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: () => null,
	isRasterImageRelPath: () => false,
	fileTypeIconHtmlForRelPath: () => '',
}));

/** 渲染历史消息气泡并返回容器 */
function renderMessage(parts: UserMessagePart[]) {
	return render(<UserMessageRich segments={partsToSegments(parts)} onFileClick={() => undefined} />);
}

/** 知识库（整库 + 文档）引用与文本混合：chip 与文本全部回显 */
it('历史消息里的知识库引用回显为只读 chip', () => {
	const { container } = renderMessage([
		{ kind: 'knowledge_base_ref', baseId: 7, name: '产品知识库' },
		{ kind: 'text', text: '帮我查一下' },
		{ kind: 'knowledge_item_ref', itemId: 'it-1', baseId: 7, name: '需求文档.md' },
	]);
	const baseChip = container.querySelector('.ref-inline-kb-base-chip--readonly');
	const itemChip = container.querySelector('.ref-inline-kb-item-chip--readonly');
	expect(baseChip?.textContent).toBe('产品知识库');
	expect(itemChip?.textContent).toBe('需求文档.md');
	expect(container.textContent).toBe('产品知识库帮我查一下需求文档.md');
});

/** 纯文本历史消息不产生引用 chip（回归保护） */
it('纯文本历史消息不渲染引用 chip', () => {
	const { container } = renderMessage([{ kind: 'text', text: '只有文字' }]);
	expect(container.querySelector('.ref-inline-kb-base-chip--readonly')).toBeNull();
	expect(container.querySelector('.ref-inline-kb-item-chip--readonly')).toBeNull();
	expect(container.textContent).toBe('只有文字');
});
