/**
 * 内建命令扩展接口单测：注册、替换、渲染与非法定义拒绝。
 */
import { createShellBuiltinRegistry, renderShellBuiltins } from '../shellBuiltinCore';

describe('内建命令注册表', () => {
	it('注册后可按名解析并按注册顺序渲染', () => {
		const registry = createShellBuiltinRegistry([
			{ name: 'say', definition: 'say() { echo "$@"; }' },
			{ name: 'open', definition: 'open() { echo open "$@"; }' },
		]);
		expect(registry.resolve('say')?.definition).toBe('say() { echo "$@"; }');
		expect(registry.list().map((item) => item.name)).toEqual(['say', 'open']);
		expect(registry.render()).toBe('say() { echo "$@"; }\nopen() { echo open "$@"; }\n');
	});

	it('同名注册替换旧定义', () => {
		const registry = createShellBuiltinRegistry();
		registry.register({ name: 'say', definition: 'say() { echo one; }' });
		registry.register({ name: 'say', definition: 'say() { echo two; }' });
		expect(registry.list()).toHaveLength(1);
		expect(registry.resolve('say')?.definition).toContain('two');
	});

	it('非法命令名与空定义被拒绝', () => {
		const registry = createShellBuiltinRegistry();
		expect(() => registry.register({ name: 'bad name', definition: 'x' })).toThrow(/非法/);
		expect(() => registry.register({ name: 'say', definition: '   ' })).toThrow(/为空/);
	});

	it('空列表渲染为空串', () => {
		expect(renderShellBuiltins([])).toBe('');
	});
});
