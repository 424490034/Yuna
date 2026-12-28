import { nullForUndefined } from '../../../../../../agent-chat/src/utils/settingsPayloadNull';

describe('settingsPayloadNull', () => {
	it('把继承/清空写入的 undefined 转为显式 null 并保留其他键', () => {
		expect(nullForUndefined({ title: undefined, memory: 'model-a', nested: { a: undefined } })).toEqual({
			title: null,
			memory: 'model-a',
			nested: { a: null },
		});
	});
});
