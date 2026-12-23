import {
	CHAT_AUTO_SCROLL_CHANGED_EVENT,
	CHAT_AUTO_SCROLL_LS_KEY,
	DEFAULT_CHAT_AUTO_SCROLL_ENABLED,
	DEFAULT_STARTUP_WINDOW_PREFERENCE,
	DEFAULT_STEP_SUMMARIES_ENABLED,
	STARTUP_WINDOW_PREFERENCE_LS_KEY,
	STEP_SUMMARIES_CHANGED_EVENT,
	STEP_SUMMARIES_LS_KEY,
	normalizeChatAutoScrollEnabled,
	normalizeStartupWindowPreference,
	normalizeStepSummariesEnabled,
	readChatAutoScrollEnabled,
	readStartupWindowPreference,
	readStepSummariesEnabled,
	writeChatAutoScrollEnabled,
	writeStartupWindowPreference,
	writeStepSummariesEnabled,
} from '../../../../../../agent-chat/src/utils/preferencesSettings';
import { readLocal, writeLocal } from '../../../../../../agent-chat/src/utils/localStore';

jest.mock('../../../../../../agent-chat/src/utils/localStore', () => ({
	readLocal: jest.fn(),
	writeLocal: jest.fn(),
}));

const readLocalMock = readLocal as jest.Mock;
const writeLocalMock = writeLocal as jest.Mock;

describe('normalizeStartupWindowPreference', () => {
	it('合法值原样返回', () => {
		expect(normalizeStartupWindowPreference('system')).toBe('system');
		expect(normalizeStartupWindowPreference('agent')).toBe('agent');
		expect(normalizeStartupWindowPreference('editor')).toBe('editor');
	});

	it('缺失或非法值回落默认（system）', () => {
		expect(normalizeStartupWindowPreference(undefined)).toBe(DEFAULT_STARTUP_WINDOW_PREFERENCE);
		expect(normalizeStartupWindowPreference(null)).toBe(DEFAULT_STARTUP_WINDOW_PREFERENCE);
		expect(normalizeStartupWindowPreference('')).toBe(DEFAULT_STARTUP_WINDOW_PREFERENCE);
		expect(normalizeStartupWindowPreference('invalid')).toBe(DEFAULT_STARTUP_WINDOW_PREFERENCE);
		expect(normalizeStartupWindowPreference(123)).toBe(DEFAULT_STARTUP_WINDOW_PREFERENCE);
	});
});

describe('readStartupWindowPreference', () => {
	it('从本地缓存读取合法值', () => {
		readLocalMock.mockReturnValue('editor');
		expect(readStartupWindowPreference()).toBe('editor');
		expect(readLocalMock).toHaveBeenCalledWith(STARTUP_WINDOW_PREFERENCE_LS_KEY);
	});

	it('缓存缺失时回落默认', () => {
		readLocalMock.mockReturnValue(undefined);
		expect(readStartupWindowPreference()).toBe(DEFAULT_STARTUP_WINDOW_PREFERENCE);
	});

	it('缓存非法时回落默认', () => {
		readLocalMock.mockReturnValue('nonsense');
		expect(readStartupWindowPreference()).toBe(DEFAULT_STARTUP_WINDOW_PREFERENCE);
	});
});

describe('writeStartupWindowPreference', () => {
	it('写入本地缓存指定键', () => {
		writeStartupWindowPreference('agent');
		expect(writeLocalMock).toHaveBeenCalledWith(STARTUP_WINDOW_PREFERENCE_LS_KEY, 'agent');
	});
});

describe('会话自动滚动开关', () => {
	it('缺省开启，仅显式 false 视为关闭', () => {
		expect(DEFAULT_CHAT_AUTO_SCROLL_ENABLED).toBe(true);
		expect(normalizeChatAutoScrollEnabled(undefined)).toBe(true);
		expect(normalizeChatAutoScrollEnabled(true)).toBe(true);
		expect(normalizeChatAutoScrollEnabled(false)).toBe(false);
		expect(normalizeChatAutoScrollEnabled('false')).toBe(true);
	});

	it('读取缓存：布尔与字符串两种历史写法均可识别', () => {
		readLocalMock.mockReturnValue(false);
		expect(readChatAutoScrollEnabled()).toBe(false);
		readLocalMock.mockReturnValue('false');
		expect(readChatAutoScrollEnabled()).toBe(false);
		readLocalMock.mockReturnValue(true);
		expect(readChatAutoScrollEnabled()).toBe(true);
		readLocalMock.mockReturnValue('true');
		expect(readChatAutoScrollEnabled()).toBe(true);
		expect(readLocalMock).toHaveBeenCalledWith(CHAT_AUTO_SCROLL_LS_KEY);
	});

	it('缓存缺失或异常时回落默认开启', () => {
		readLocalMock.mockReturnValue(undefined);
		expect(readChatAutoScrollEnabled()).toBe(true);
		readLocalMock.mockReturnValue('nonsense');
		expect(readChatAutoScrollEnabled()).toBe(true);
	});

	it('写入缓存使用字符串布尔值', () => {
		writeChatAutoScrollEnabled(false);
		expect(writeLocalMock).toHaveBeenCalledWith(CHAT_AUTO_SCROLL_LS_KEY, 'false');
		writeChatAutoScrollEnabled(true);
		expect(writeLocalMock).toHaveBeenCalledWith(CHAT_AUTO_SCROLL_LS_KEY, 'true');
	});

	it('写入后派发同窗口变更事件，供嵌入式面板同步', () => {
		const listener = jest.fn();
		window.addEventListener(CHAT_AUTO_SCROLL_CHANGED_EVENT, listener);
		writeChatAutoScrollEnabled(false);
		expect(listener).toHaveBeenCalledTimes(1);
		window.removeEventListener(CHAT_AUTO_SCROLL_CHANGED_EVENT, listener);
	});
});

describe('逐条工具步摘要开关（display.stepSummaries）', () => {
	it('缺省开启，仅显式 false 视为关闭', () => {
		expect(DEFAULT_STEP_SUMMARIES_ENABLED).toBe(true);
		expect(normalizeStepSummariesEnabled(undefined)).toBe(true);
		expect(normalizeStepSummariesEnabled(true)).toBe(true);
		expect(normalizeStepSummariesEnabled(false)).toBe(false);
		expect(normalizeStepSummariesEnabled('false')).toBe(true);
	});

	it('读取缓存：布尔与字符串两种写法均可识别', () => {
		readLocalMock.mockReturnValue(false);
		expect(readStepSummariesEnabled()).toBe(false);
		readLocalMock.mockReturnValue('false');
		expect(readStepSummariesEnabled()).toBe(false);
		readLocalMock.mockReturnValue(true);
		expect(readStepSummariesEnabled()).toBe(true);
		readLocalMock.mockReturnValue('true');
		expect(readStepSummariesEnabled()).toBe(true);
		expect(readLocalMock).toHaveBeenCalledWith(STEP_SUMMARIES_LS_KEY);
	});

	it('缓存缺失或异常时回落默认开启', () => {
		readLocalMock.mockReturnValue(undefined);
		expect(readStepSummariesEnabled()).toBe(true);
		readLocalMock.mockReturnValue('nonsense');
		expect(readStepSummariesEnabled()).toBe(true);
	});

	it('写入缓存使用字符串布尔值并派发变更事件', () => {
		const listener = jest.fn();
		window.addEventListener(STEP_SUMMARIES_CHANGED_EVENT, listener);
		writeStepSummariesEnabled(false);
		expect(writeLocalMock).toHaveBeenCalledWith(STEP_SUMMARIES_LS_KEY, 'false');
		writeStepSummariesEnabled(true);
		expect(writeLocalMock).toHaveBeenCalledWith(STEP_SUMMARIES_LS_KEY, 'true');
		expect(listener).toHaveBeenCalledTimes(2);
		window.removeEventListener(STEP_SUMMARIES_CHANGED_EVENT, listener);
	});
});
