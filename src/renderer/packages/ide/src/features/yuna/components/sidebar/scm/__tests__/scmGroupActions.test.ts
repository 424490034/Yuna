/**
 * scmGroupActions 测试：丢弃与暂存冲突的确认文案映射。
 */

import { createTranslate } from '../../../../../../../../agent-chat/src/i18n';
import {
	buildScmDiscardAllCopy,
	buildScmDiscardFileCopy,
	buildScmRowMenuItems,
	buildScmStageConflictsCopy,
} from '../../../../../../../../agent-chat/src/components/sidebar/scm/scmGroupActions';

const t = createTranslate('zh-CN');

describe('丢弃确认文案', () => {
	it('未跟踪文件使用删除文案并提示回收站', () => {
		expect(buildScmDiscardFileCopy(t, 'new.ts', true)).toEqual({
			body: '确定要删除未跟踪文件 "new.ts" 吗？',
			okText: '删除文件',
			hint: '可从回收站还原该文件。',
		});
	});

	it('已跟踪文件使用放弃文案', () => {
		expect(buildScmDiscardFileCopy(t, 'src/a.ts', false)).toEqual({
			body: '确定要放弃 "src/a.ts" 中的更改吗？',
			okText: '放弃文件',
		});
	});

	it('未跟踪全部使用删除全部文案并提示回收站', () => {
		expect(buildScmDiscardAllCopy(t, 2, true)).toEqual({
			body: '确定要删除这 2 个未跟踪文件吗？',
			okText: '删除全部 2 个文件',
			hint: '可从回收站还原该文件。',
		});
	});

	it('已跟踪全部使用放弃所有文案', () => {
		expect(buildScmDiscardAllCopy(t, 3, false)).toEqual({
			body: '确定要放弃所有更改吗？\n\n此操作不可撤销！',
			okText: '放弃所有更改',
		});
	});
});

describe('暂存冲突确认文案', () => {
	it('使用冲突暂存标题与数量文案', () => {
		expect(buildScmStageConflictsCopy(t, 2)).toEqual({
			title: '暂存全部合并冲突',
			body: '确定要暂存 2 个存在合并冲突的文件吗？',
		});
	});
});

describe('行菜单查看文件历史', () => {
	it('提供回调时在打开文件之后插入查看文件历史', () => {
		const items = buildScmRowMenuItems({
			t,
			state: 'workingTree',
			onOpenFile: jest.fn(),
			onOpenChange: jest.fn(),
			onCopyPath: jest.fn(),
			onReveal: jest.fn(),
			onStage: jest.fn(),
			onUnstage: jest.fn(),
			onDiscard: jest.fn(),
			onOpenFileHistory: jest.fn(),
		});

		expect(items.map((item) => item.key)).toEqual([
			'openChange',
			'openFile',
			'openFileHistory',
			'stage',
			'unstage',
			'discard',
			'revealInOs',
			'copyPath',
		]);
		expect(items.find((item) => item.key === 'openFileHistory')?.label).toBe('查看文件历史');
	});

	it('缺省回调时不渲染查看文件历史项', () => {
		const items = buildScmRowMenuItems({
			t,
			state: 'workingTree',
			onOpenFile: jest.fn(),
			onOpenChange: jest.fn(),
			onCopyPath: jest.fn(),
			onReveal: jest.fn(),
			onStage: jest.fn(),
			onUnstage: jest.fn(),
			onDiscard: jest.fn(),
		});

		expect(items.find((item) => item.key === 'openFileHistory')).toBeUndefined();
	});
});
