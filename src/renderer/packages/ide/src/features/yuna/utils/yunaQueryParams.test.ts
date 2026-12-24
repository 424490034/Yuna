/** 窗口打开参数读取单测：search 段与 hash 段兼容（独立窗口路径类种子参数依赖此模块） */
import { readYunaQueryFlag, readYunaQueryText } from '../../../../../agent-chat/src/utils/yunaQueryParams';

describe('readYunaQueryText', () => {
	it('优先读取 search 段并解码', () => {
		expect(
			readYunaQueryText('projectPath', {
				search: '?projectPath=D%3A%5Cwork%5Cproj',
				hash: '',
			}),
		).toBe('D:\\work\\proj');
	});

	it('search 段未命中时回落 hash 段查询串', () => {
		expect(
			readYunaQueryText('projectPath', {
				search: '',
				hash: '#/yuna?projectPath=%2Ftmp%2Fproj',
			}),
		).toBe('/tmp/proj');
	});

	it('两段均未命中时返回空串', () => {
		expect(readYunaQueryText('projectPath', { search: '?other=1', hash: '#/yuna' })).toBe('');
	});
});

describe('readYunaQueryFlag', () => {
	it('search 段为 1 时为真', () => {
		expect(
			readYunaQueryFlag('terminalWindow', { search: '?terminalWindow=1', hash: '' }),
		).toBe(true);
	});

	it('search 段非 1 但 hash 段为 1 时仍为真', () => {
		expect(
			readYunaQueryFlag('terminalWindow', {
				search: '?terminalWindow=0',
				hash: '#/yuna?terminalWindow=1',
			}),
		).toBe(true);
	});

	it('两段均非 1 时为假', () => {
		expect(
			readYunaQueryFlag('terminalWindow', { search: '?terminalWindow=true', hash: '#/yuna' }),
		).toBe(false);
	});
});
