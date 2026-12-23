/**
 * openEditorsPrefs 单测 — 排序模式持久化、循环切换与订阅：
 * 合法值读写、非法值回落默认、多实例共享同步、三模式标题文案双语齐备。
 */

import { renderHook, act } from '@testing-library/react';
import { readLocal, writeLocal } from '../../../../../../agent-chat/src/utils/localStore';
import {
	OPEN_EDITORS_SORT_ORDER_LS_KEY,
	OPEN_EDITORS_SORT_LABEL_KEYS,
	normalizeOpenEditorsSortOrder,
	readOpenEditorsSortOrder,
	writeOpenEditorsSortOrder,
	nextOpenEditorsSortOrder,
	useOpenEditorsSortPrefs,
} from '../../../../../../agent-chat/src/explorer/openEditorsPrefs';
import { messagesEn } from '../../../../../../agent-chat/src/i18n/messages.en';
import { messagesZhCN } from '../../../../../../agent-chat/src/i18n/messages.zh-CN';

jest.mock('../../../../../../agent-chat/src/utils/localStore', () => ({
	readLocal: jest.fn(),
	writeLocal: jest.fn(),
}));

const readLocalMock = readLocal as jest.Mock;
const writeLocalMock = writeLocal as jest.Mock;

describe('normalizeOpenEditorsSortOrder', () => {
	it('三种合法模式原样返回', () => {
		expect(normalizeOpenEditorsSortOrder('editorOrder')).toBe('editorOrder');
		expect(normalizeOpenEditorsSortOrder('alphabetical')).toBe('alphabetical');
		expect(normalizeOpenEditorsSortOrder('fullPath')).toBe('fullPath');
	});

	it('缺失或非法值回落 editorOrder', () => {
		expect(normalizeOpenEditorsSortOrder(undefined)).toBe('editorOrder');
		expect(normalizeOpenEditorsSortOrder(null)).toBe('editorOrder');
		expect(normalizeOpenEditorsSortOrder('')).toBe('editorOrder');
		expect(normalizeOpenEditorsSortOrder('nonsense')).toBe('editorOrder');
	});
});

describe('readOpenEditorsSortOrder / writeOpenEditorsSortOrder', () => {
	it('读取持久化合法值', () => {
		readLocalMock.mockReturnValue('fullPath');
		expect(readOpenEditorsSortOrder()).toBe('fullPath');
		expect(readLocalMock).toHaveBeenCalledWith(OPEN_EDITORS_SORT_ORDER_LS_KEY);
	});

	it('读取非法值回落默认', () => {
		readLocalMock.mockReturnValue('nonsense');
		expect(readOpenEditorsSortOrder()).toBe('editorOrder');
	});

	it('写入指定持久化键', () => {
		writeOpenEditorsSortOrder('alphabetical');
		expect(writeLocalMock).toHaveBeenCalledWith(OPEN_EDITORS_SORT_ORDER_LS_KEY, 'alphabetical');
	});
});

describe('nextOpenEditorsSortOrder', () => {
	it('三种模式依次循环', () => {
		expect(nextOpenEditorsSortOrder('editorOrder')).toBe('alphabetical');
		expect(nextOpenEditorsSortOrder('alphabetical')).toBe('fullPath');
		expect(nextOpenEditorsSortOrder('fullPath')).toBe('editorOrder');
	});
});

describe('OPEN_EDITORS_SORT_LABEL_KEYS', () => {
	it('三种模式标题文案键中英齐备', () => {
		for (const key of Object.values(OPEN_EDITORS_SORT_LABEL_KEYS)) {
			expect(messagesEn[key]).toBeTruthy();
			expect(messagesZhCN[key]).toBeTruthy();
		}
	});
});

describe('useOpenEditorsSortPrefs', () => {
	it('默认返回 editorOrder 且 setter 写入持久化', () => {
		const { result } = renderHook(() => useOpenEditorsSortPrefs());
		expect(result.current.sortOrder).toBe('editorOrder');
		act(() => {
			result.current.setSortOrder('alphabetical');
		});
		expect(result.current.sortOrder).toBe('alphabetical');
		expect(writeLocalMock).toHaveBeenLastCalledWith(OPEN_EDITORS_SORT_ORDER_LS_KEY, 'alphabetical');
	});

	it('重复设置同值不写持久化', () => {
		const { result } = renderHook(() => useOpenEditorsSortPrefs());
		writeLocalMock.mockClear();
		act(() => {
			result.current.setSortOrder(result.current.sortOrder);
		});
		expect(writeLocalMock).not.toHaveBeenCalled();
	});

	it('多实例共享状态：一处切换另一处同步', () => {
		const a = renderHook(() => useOpenEditorsSortPrefs());
		const b = renderHook(() => useOpenEditorsSortPrefs());
		act(() => {
			a.result.current.setSortOrder('fullPath');
		});
		expect(b.result.current.sortOrder).toBe('fullPath');
	});
});
