import {
	DEFAULT_STARTUP_WINDOW_PREFERENCE,
	STARTUP_WINDOW_PREFERENCE_LS_KEY,
	normalizeStartupWindowPreference,
	readStartupWindowPreference,
	writeStartupWindowPreference,
} from '../preferencesSettings';
import { readLocal, writeLocal } from '../localStore';

jest.mock('../localStore', () => ({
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
