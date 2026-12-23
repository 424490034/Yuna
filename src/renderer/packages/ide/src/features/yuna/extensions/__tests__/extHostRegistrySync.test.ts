import { resolveDesiredHostIds, resolveUnregisterIds } from '../../../../../../agent-chat/src/extensions/extHostRegistrySync';

describe('扩展宿主集合对齐', () => {
	it('总开关关闭时目标集合为空', () => {
		expect(resolveDesiredHostIds([{ id: 'a.one', enabled: true }], false)).toEqual([]);
	});

	it('目标集合只保留已启用的扩展', () => {
		expect(
			resolveDesiredHostIds(
				[
					{ id: 'a.one', enabled: true },
					{ id: 'b.two', enabled: false },
					{ id: 'c.three', enabled: true },
				],
				true
			)
		).toEqual(['a.one', 'c.three']);
	});

	it('宿主内已注册但不在目标集合内的需要注销', () => {
		expect(resolveUnregisterIds(['a.one', 'b.two', 'c.three'], ['c.three', 'd.four'])).toEqual([
			'a.one',
			'b.two',
		]);
	});

	it('目标集合覆盖全部已注册时不产生注销', () => {
		expect(resolveUnregisterIds(['a.one'], ['a.one', 'b.two'])).toEqual([]);
		expect(resolveUnregisterIds([], ['a.one'])).toEqual([]);
	});
});
