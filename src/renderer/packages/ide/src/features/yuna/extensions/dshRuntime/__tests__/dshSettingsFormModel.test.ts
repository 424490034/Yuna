/** SettingsFormModel 等价实现用例：字段解析、暂存编辑、保存围栏与非法草稿阻断。 */
import {
	SettingsFormModel,
	settingsNumberField,
	settingsTextField,
	type SettingsFormScope,
} from '../dshSettingsFormModel';

/** 构造可变作用域快照与 mutate 桩 */
function createScope(value: Record<string, unknown> = {}, user: Record<string, unknown> = {}) {
	/** 当前快照 */
	const snapshot = { status: 'ready' as const, value, base: {}, user, writable: true, revision: 7 };
	/** mutate 调用桩 */
	const mutate = jest.fn(async () => true);
	/** 订阅集合 */
	const listeners = new Set<() => void>();
	/** 测试作用域 */
	const scope: SettingsFormScope<Record<string, unknown>> = {
		getSnapshot: () => snapshot,
		subscribe: (listener) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		mutate,
	};
	return { scope, mutate, snapshot };
}

describe('dshSettingsFormModel', () => {
	it('数字/文本字段的格式与解析语义', () => {
		expect(settingsNumberField('n').format(12)).toBe('12');
		expect(settingsNumberField('n').format('x')).toBe('');
		expect(settingsNumberField('n').parse('  ')).toEqual({ kind: 'clear' });
		expect(settingsNumberField('n').parse(' 1.5 ')).toEqual({ kind: 'set', value: 1.5 });
		expect(settingsNumberField('n').parse('abc')).toBeUndefined();
		expect(settingsTextField('s').parse('')).toEqual({ kind: 'clear' });
		expect(settingsTextField('s').parse(' hi ')).toEqual({ kind: 'set', value: 'hi' });
	});

	it('编辑后 dirty，保存以基线 revision 围栏提交 set 操作并清空草稿', async () => {
		const { scope, mutate } = createScope();
		const model = new SettingsFormModel(scope, [settingsTextField('timeoutMs')]);
		/** 绑定后的表单投影 store */
		const store = model.bind(() => model.shell());
		model.actions().edit('timeoutMs', ' 250 ');
		expect(model.shell().dirty).toBe(true);
		expect(store.getSnapshot().dirty).toBe(true);
		expect(model.field('timeoutMs')).toEqual({ text: ' 250 ', overridden: true, invalid: false });
		await model.save();
		expect(mutate).toHaveBeenCalledWith([{ op: 'set', path: ['timeoutMs'], value: '250' }], 7);
		expect(model.shell().dirty).toBe(false);
		expect(model.shell().saving).toBe(false);
		expect(model.shell().failed).toBe(false);
	});

	it('非法草稿使 shell.invalid=true 且阻止保存', async () => {
		const { scope, mutate } = createScope();
		const model = new SettingsFormModel(scope, [settingsNumberField('timeoutMs')]);
		model.actions().edit('timeoutMs', 'not-a-number');
		expect(model.shell().invalid).toBe(true);
		await model.save();
		expect(mutate).not.toHaveBeenCalled();
	});

	it('resetField 在用户层存在时提交 unset；丢弃草稿后恢复原字段状态', async () => {
		const { scope, mutate } = createScope({ n: 5 }, { n: 5 });
		const model = new SettingsFormModel(scope, [settingsNumberField('n')]);
		model.actions().edit('n', '8');
		model.actions().discard();
		expect(model.field('n')).toEqual({ text: '5', overridden: true, invalid: false });
		model.actions().resetField('n');
		await model.save();
		expect(mutate).toHaveBeenCalledWith([{ op: 'unset', path: ['n'] }], 7);
	});

	it('writable=false 或空计划时 save 不发写入；discard 清失败态', async () => {
		const { scope, mutate, snapshot } = createScope();
		const model = new SettingsFormModel(scope, [settingsTextField('s')]);
		await model.save();
		expect(mutate).not.toHaveBeenCalled();
		snapshot.writable = false;
		model.actions().edit('s', 'x');
		await model.save();
		expect(mutate).not.toHaveBeenCalled();
		model.actions().discard();
		expect(model.shell().dirty).toBe(false);
	});
});
