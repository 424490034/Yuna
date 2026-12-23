/**
 * 富文本静态提及 tag（Branch/Browser/Files/电脑操作）契约：
 * 展示态只保留 tag，wire token 由 tag 数据承载，不再额外渲染裸文本；
 * 回读/复制/粘贴都必须保真还原 wire token。
 */
import {
	applyStaticTagInsert,
	insertPlainTextWithStaticTagsAtCaret,
	readSegmentsFromRoot,
	serializeComposerSelectionToWire,
	writeSegmentsToRoot,
	STATIC_TAG_CLASS,
	type FileChipDomHandlers,
} from '../../../../../../agent-chat/src/utils/composerRichDom';
import { segmentsToWireText } from '../../../../../../agent-chat/src/utils/composerSegments';

// info 文件图标模块依赖 react-dom/server，与本契约无关，替换为占位
jest.mock('../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: () => null,
	fileTypeIconHtmlForRelPath: () => '',
	isRasterImageRelPath: () => false,
}));

// info DOM 结构变更回调桩（测试不关心副作用）
const handlers: FileChipDomHandlers = {
	onPreview: () => undefined,
	onStructureChange: () => undefined,
};

// info 把光标移到根节点末尾（锚点落在末尾文本节点上，贴近真实输入态）
function placeCaretAtEnd(root: HTMLElement): void {
	const range = document.createRange();
	const last = root.lastChild;
	if (last && last.nodeType === Node.TEXT_NODE) {
		range.setStart(last, (last.textContent ?? '').length);
		range.collapse(true);
	} else {
		range.selectNodeContents(root);
		range.collapse(false);
	}
	const selection = window.getSelection();
	selection?.removeAllRanges();
	selection?.addRange(range);
}

// info 构造挂载在 body 上的富文本根并写入初始文本
function createRoot(text: string): HTMLDivElement {
	const root = document.createElement('div');
	root.contentEditable = 'true';
	root.appendChild(document.createTextNode(text));
	document.body.appendChild(root);
	placeCaretAtEnd(root);
	return root;
}

afterEach(() => {
	document.body.innerHTML = '';
	window.getSelection()?.removeAllRanges();
});

describe('applyStaticTagInsert', () => {
	it('只渲染 tag，不再额外显示裸 @token', () => {
		const root = createRoot('@电脑');
		applyStaticTagInsert(root, '电脑操作', '@电脑操作', handlers);

		expect(root.querySelectorAll(`.${STATIC_TAG_CLASS}`)).toHaveLength(1);
		expect(root.textContent).toBe('电脑操作 ');
		expect(root.textContent).not.toContain('@电脑操作');
		expect(segmentsToWireText(readSegmentsFromRoot(root))).toBe('@电脑操作 ');
	});

	it('Browser tag 保留页面上下文，wire 仍含 @Browser', () => {
		const root = createRoot('@Brow');
		applyStaticTagInsert(root, 'Browser', '@Browser', handlers, '「示例页」https://example.com/ ');

		const tag = root.querySelector(`.${STATIC_TAG_CLASS}`);
		expect(tag?.textContent).toBe('Browser');
		expect(root.textContent).toBe('Browser 「示例页」https://example.com/ ');
		expect(segmentsToWireText(readSegmentsFromRoot(root))).toBe(
			'@Browser 「示例页」https://example.com/ '
		);
	});
});

describe('静态 tag 复制', () => {
	it('仅选中 tag 时复制得到完整 wire token', () => {
		const root = createRoot('@Branch');
		applyStaticTagInsert(root, 'Branch', '@Branch', handlers);

		const tag = root.querySelector(`.${STATIC_TAG_CLASS}`) as HTMLElement;
		const range = document.createRange();
		range.selectNode(tag);

		expect(serializeComposerSelectionToWire(root, range)).toBe('@Branch');
	});

	it('文本 + tag + 文本混合选区复制保持 wire 顺序', () => {
		const root = createRoot('前 @Branch');
		applyStaticTagInsert(root, 'Branch', '@Branch', handlers);
		root.appendChild(document.createTextNode('后'));

		const range = document.createRange();
		range.selectNodeContents(root);

		expect(serializeComposerSelectionToWire(root, range)).toBe('前 @Branch 后');
	});
});

describe('受控写回', () => {
	it('文本段中的静态 token 重建为 tag，不再输出裸 token', () => {
		const root = document.createElement('div');
		writeSegmentsToRoot(root, [{ id: 't1', kind: 'text', text: '@Branch 看下' }], handlers);

		expect(root.querySelectorAll(`.${STATIC_TAG_CLASS}`)).toHaveLength(1);
		expect(root.textContent).toBe('Branch 看下');
		expect(segmentsToWireText(readSegmentsFromRoot(root))).toBe('@Branch 看下');
	});
});

describe('insertPlainTextWithStaticTagsAtCaret', () => {
	it('粘贴文本中的静态 token 还原为 tag，其余保持纯文本', () => {
		const root = createRoot('');
		insertPlainTextWithStaticTagsAtCaret(root, '@Branch 看下\n@电脑操作 截屏');

		expect(root.querySelectorAll(`.${STATIC_TAG_CLASS}`)).toHaveLength(2);
		expect(root.querySelectorAll('br')).toHaveLength(1);
		expect(segmentsToWireText(readSegmentsFromRoot(root))).toBe('@Branch 看下\n@电脑操作 截屏');
	});

	it('Browser / Files token 同样还原为 tag', () => {
		const root = createRoot('');
		insertPlainTextWithStaticTagsAtCaret(root, '@Browser 打开 @Files 引用');

		expect(root.querySelectorAll(`.${STATIC_TAG_CLASS}`)).toHaveLength(2);
		expect(segmentsToWireText(readSegmentsFromRoot(root))).toBe('@Browser 打开 @Files 引用');
	});

	it('普通 @ 文本不误判为静态 tag', () => {
		const root = createRoot('');
		insertPlainTextWithStaticTagsAtCaret(root, '@Branchx 保留纯文本');

		expect(root.querySelectorAll(`.${STATIC_TAG_CLASS}`)).toHaveLength(0);
		expect(root.textContent).toBe('@Branchx 保留纯文本');
	});

	it('邮箱、域名、路径中的 token 不误判', () => {
		const root = createRoot('');
		insertPlainTextWithStaticTagsAtCaret(
			root,
			'user@Branch.com @Files.md @Branch/feature'
		);

		expect(root.querySelectorAll(`.${STATIC_TAG_CLASS}`)).toHaveLength(0);
	});
});
