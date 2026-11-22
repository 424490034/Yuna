/**
 * 内建命令扩展接口：宿主 shell 启动前注入的函数/别名定义。
 *
 * 本阶段不提供完整 coreutils 实现，只固定可扩展契约：每个内建命令给出
 * 当前 shell 下的定义片段，按注册顺序拼接后放在用户命令之前。
 */

/** 一个内建命令定义 */
export interface ShellBuiltin {
	/** 命令名（同一注册表内唯一，不允许空白与控制字符） */
	name: string;
	/** 当前 shell 下的定义片段（函数或别名） */
	definition: string;
}

/** 内建命令注册表 */
export interface ShellBuiltinRegistry {
	/** 注册或替换同名内建命令 */
	register(builtin: ShellBuiltin): void;
	/** 按名查找 */
	resolve(name: string): ShellBuiltin | undefined;
	/** 按注册顺序列出全部定义 */
	list(): ShellBuiltin[];
	/** 渲染为可置于用户命令之前的前缀 */
	render(): string;
}

/** 命令名合法性（shell 标识符习惯，额外允许点与连字符） */
const BUILTIN_NAME = /^[A-Za-z_][A-Za-z0-9_.-]*$/;

/**
 * 校验内建命令定义。
 * @param builtin 待校验定义
 */
function assertBuiltin(builtin: ShellBuiltin): void {
	if (!BUILTIN_NAME.test(builtin.name)) {
		throw new Error(`内建命令名非法：${JSON.stringify(builtin.name)}`);
	}
	if (builtin.definition.trim().length === 0) {
		throw new Error(`内建命令定义为空：${builtin.name}`);
	}
}

/**
 * 把内建命令定义渲染为 shell 前缀。
 * @param builtins 内建命令列表
 * @returns 定义串（末尾带换行）；空列表为空串
 */
export function renderShellBuiltins(builtins: readonly ShellBuiltin[]): string {
	const definitions = builtins.map((builtin) => builtin.definition.trim()).filter(Boolean);
	return definitions.length > 0 ? `${definitions.join('\n')}\n` : '';
}

/**
 * 创建内建命令注册表。
 * @param initial 初始定义
 * @returns 注册表实例
 */
export function createShellBuiltinRegistry(initial: readonly ShellBuiltin[] = []): ShellBuiltinRegistry {
	const entries = new Map<string, ShellBuiltin>();
	const registry: ShellBuiltinRegistry = {
		register(builtin: ShellBuiltin): void {
			assertBuiltin(builtin);
			entries.set(builtin.name, { ...builtin });
		},
		resolve(name: string): ShellBuiltin | undefined {
			const found = entries.get(name);
			return found ? { ...found } : undefined;
		},
		list(): ShellBuiltin[] {
			return [...entries.values()].map((builtin) => ({ ...builtin }));
		},
		render(): string {
			return renderShellBuiltins([...entries.values()]);
		},
	};
	for (const builtin of initial) registry.register(builtin);
	return registry;
}
