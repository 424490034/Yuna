/**
 * 侧栏空白区拖入追加参考根纯函数测试 — 仅仓外文件、需 shell/工作区就绪、请求中不重复触发。
 */

import {
	collectSidebarReferenceDropPaths,
	folderAbsPathOf,
	isSidebarTreeDropTarget,
	shouldPreventSidebarDragOver,
} from '../../../../../../../agent-chat/src/components/sidebar/editorExplorerSidebarUtils';
import { EXPLORER_DRAG_MIME } from '../../../../../../../agent-chat/src/utils/explorerDropImport';

/** 固定解析器：按输入返回 `path:${值}` */
const resolver = (file: unknown): string | null => (typeof file === 'string' ? `path:${file}` : null);

describe('侧栏空白区拖入追加参考根', () => {
	it('仓外文件拖入返回可解析的绝对路径列表', () => {
		const paths = collectSidebarReferenceDropPaths({
			types: ['Files'],
			files: ['a', 'b'],
			hasShellAndWorkspace: true,
			busy: false,
			resolveFilePath: resolver,
		});
		expect(paths).toEqual(['path:a', 'path:b']);
	});

	it('仓内拖动不追加参考根', () => {
		const paths = collectSidebarReferenceDropPaths({
			types: [EXPLORER_DRAG_MIME],
			files: ['a'],
			hasShellAndWorkspace: true,
			busy: false,
			resolveFilePath: resolver,
		});
		expect(paths).toEqual([]);
	});

	it('添加请求进行中不重复触发', () => {
		const paths = collectSidebarReferenceDropPaths({
			types: ['Files'],
			files: ['a'],
			hasShellAndWorkspace: true,
			busy: true,
			resolveFilePath: resolver,
		});
		expect(paths).toEqual([]);
	});

	it('shell/工作区未就绪时忽略拖入', () => {
		const paths = collectSidebarReferenceDropPaths({
			types: ['Files'],
			files: ['a'],
			hasShellAndWorkspace: false,
			busy: false,
			resolveFilePath: resolver,
		});
		expect(paths).toEqual([]);
	});

	it('仅保留可解析路径；空文件列表返回空', () => {
		expect(
			collectSidebarReferenceDropPaths({
				types: ['Files'],
				files: ['a', 42 as unknown, 'b'],
				hasShellAndWorkspace: true,
				busy: false,
				resolveFilePath: resolver,
			}),
		).toEqual(['path:a', 'path:b']);
		expect(
			collectSidebarReferenceDropPaths({
				types: ['Files'],
				files: [],
				hasShellAndWorkspace: true,
				busy: false,
				resolveFilePath: resolver,
			}),
		).toEqual([]);
	});

	it('dragover 仅对文件拖拽或仓内拖动阻止默认导航', () => {
		expect(shouldPreventSidebarDragOver(['Files'])).toBe(true);
		expect(shouldPreventSidebarDragOver([EXPLORER_DRAG_MIME])).toBe(true);
		expect(shouldPreventSidebarDragOver(['text/plain'])).toBe(false);
	});

	it('树内落点识别：树容器内为真，外部为假', () => {
		const tree = document.createElement('div');
		tree.setAttribute('data-explorer-tree', '');
		const child = document.createElement('span');
		tree.appendChild(child);
		expect(isSidebarTreeDropTarget(child)).toBe(true);
		expect(isSidebarTreeDropTarget(document.createElement('span'))).toBe(false);
		expect(isSidebarTreeDropTarget(null)).toBe(false);
	});
});

describe('folderAbsPathOf', () => {
	it('按根键拼接绝对路径，未知根返回 null', () => {
		const folders = [{ rootKey: 'main', name: 'ws', kind: 'main' as const, absPath: 'D:/ws', exists: true }];
		expect(folderAbsPathOf(folders, 'main', 'src/a.ts')).toBe('D:/ws/src/a.ts');
		expect(folderAbsPathOf(folders, 'ref', 'src/a.ts')).toBeNull();
	});
});
