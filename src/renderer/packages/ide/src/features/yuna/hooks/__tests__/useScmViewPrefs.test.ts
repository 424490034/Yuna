/**
 * SCM 视图偏好测试：默认值、持久化数据归一化与数值夹取、写入持久化。
 */
import { act, renderHook } from '@testing-library/react';
import { normalizeScmViewPrefs, useScmViewPrefs } from '../../../../../../agent-chat/src/hooks/useScmViewPrefs';
import { readLocal, writeLocal } from '../../../../../../agent-chat/src/utils/localStore';

jest.mock('../../../../../../agent-chat/src/utils/localStore', () => ({
	readLocal: jest.fn(),
	writeLocal: jest.fn(),
}));

/** 持久化写入 mock */
const writeLocalMock = writeLocal as jest.MockedFunction<typeof writeLocal>;

/** 持久化读取 mock */
const readLocalMock = readLocal as jest.MockedFunction<typeof readLocal>;

beforeEach(() => {
	writeLocalMock.mockClear();
	readLocalMock.mockReturnValue(undefined);
});

describe('normalizeScmViewPrefs（偏好归一化）', () => {
	it('无持久化数据时返回完整默认值', () => {
		expect(normalizeScmViewPrefs()).toEqual({
			viewMode: 'tree',
			sortKey: 'path',
			historyViewMode: 'tree',
			alwaysShowActions: false,
			autoReveal: true,
			untrackedChanges: 'mixed',
			alwaysShowStagedChangesGroup: false,
			openDiffOnClick: true,
			showActionButton: true,
			showInputActionButton: true,
			inputMinLineCount: 1,
			inputMaxLineCount: 10,
			inputFontSize: 13,
			compactFolders: true,
			alwaysShowRepositories: false,
			enableSmartCommit: false,
			suggestSmartCommit: true,
			postCommitCommand: 'none',
			alwaysSignOff: false,
			allowNoVerifyCommit: false,
			confirmDiscard: true,
			confirmEmptyCommits: true,
			hiddenRepos: [],
			graphRefFilter: '',
			graphShowIncoming: true,
			graphShowOutgoing: true,
		});
	});

	it('非法枚举与布尔值回落默认值', () => {
		const normalized = normalizeScmViewPrefs({
			untrackedChanges: 'unknown' as never,
			postCommitCommand: 'push' as never,
			showActionButton: 'yes' as never,
			confirmDiscard: 0 as never,
		});
		expect(normalized.untrackedChanges).toBe('mixed');
		expect(normalized.postCommitCommand).toBe('push');
		expect(normalized.showActionButton).toBe(true);
		expect(normalized.confirmDiscard).toBe(true);
	});

	it('行数与字号按区间夹取，非数字回落默认值', () => {
		expect(normalizeScmViewPrefs({ inputMinLineCount: 0 }).inputMinLineCount).toBe(1);
		expect(normalizeScmViewPrefs({ inputMinLineCount: 999 }).inputMinLineCount).toBe(50);
		expect(normalizeScmViewPrefs({ inputMaxLineCount: -5 }).inputMaxLineCount).toBe(1);
		expect(normalizeScmViewPrefs({ inputMaxLineCount: 88.6 }).inputMaxLineCount).toBe(50);
		expect(normalizeScmViewPrefs({ inputFontSize: 'abc' as never }).inputFontSize).toBe(13);
		expect(normalizeScmViewPrefs({ inputFontSize: 100 }).inputFontSize).toBe(32);
	});

	it('合法持久化值原样保留', () => {
		const normalized = normalizeScmViewPrefs({
			untrackedChanges: 'separate',
			alwaysShowStagedChangesGroup: true,
			postCommitCommand: 'sync',
			inputMinLineCount: 3,
			inputMaxLineCount: 12,
			inputFontSize: 15,
			confirmEmptyCommits: false,
		});
		expect(normalized.untrackedChanges).toBe('separate');
		expect(normalized.alwaysShowStagedChangesGroup).toBe(true);
		expect(normalized.postCommitCommand).toBe('sync');
		expect(normalized.inputMinLineCount).toBe(3);
		expect(normalized.inputMaxLineCount).toBe(12);
		expect(normalized.inputFontSize).toBe(15);
		expect(normalized.confirmEmptyCommits).toBe(false);
	});
});

describe('useScmViewPrefs（写入持久化）', () => {
	it('设置项写入同一存储键，数值夹取后落盘', () => {
		const { result } = renderHook(() => useScmViewPrefs());

		act(() => result.current.setUntrackedChanges('separate'));
		expect(writeLocalMock).toHaveBeenLastCalledWith(
			'yuna.scm.viewPrefs',
			expect.objectContaining({ untrackedChanges: 'separate' }),
		);

		act(() => result.current.setInputMinLineCount(0));
		expect(result.current.inputMinLineCount).toBe(1);
		expect(writeLocalMock).toHaveBeenLastCalledWith(
			'yuna.scm.viewPrefs',
			expect.objectContaining({ inputMinLineCount: 1 }),
		);

		act(() => result.current.setInputMaxLineCount(100));
		expect(result.current.inputMaxLineCount).toBe(50);

		act(() => result.current.setInputFontSize(99));
		expect(result.current.inputFontSize).toBe(32);

		act(() => result.current.setEnableSmartCommit(true));
		expect(result.current.enableSmartCommit).toBe(true);

		act(() => result.current.reset());
		expect(result.current.untrackedChanges).toBe('mixed');
		expect(result.current.inputFontSize).toBe(13);
		expect(result.current.enableSmartCommit).toBe(false);
	});

	it('外部偏好广播（其他窗口或启动水合）后立即同步模块状态', () => {
		const { result } = renderHook(() => useScmViewPrefs());
		act(() => result.current.setViewMode('tree'));
		readLocalMock.mockReturnValue({ viewMode: 'list' });

		act(() => {
			window.dispatchEvent(new StorageEvent('storage', { key: 'yuna.scm.viewPrefs' }));
		});

		expect(result.current.viewMode).toBe('list');
		act(() => result.current.setViewMode('tree'));
	});
});
