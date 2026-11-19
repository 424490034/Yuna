/**
 * espeak-ng WASM 模块的本地类型声明。
 *
 * 依赖包本身未提供 TypeScript 类型，这里仅声明本项目使用的工厂与虚拟文件系统接口。
 */

declare module 'espeak-ng' {
	/** espeak-ng 虚拟文件系统 */
	interface ESpeakNgModuleFS {
		/** 读取文本文件 */
		readFile(path: string, options: { encoding: 'utf8' }): string;
		/** 删除文件 */
		unlink(path: string): void;
	}

	/** espeak-ng 模块实例 */
	interface ESpeakNgModule {
		/** 虚拟文件系统 */
		FS: ESpeakNgModuleFS;
	}

	/** 工厂参数 */
	interface ESpeakNgOptions {
		/** 命令行参数 */
		arguments: string[];
	}

	/** 工厂函数 */
	const ESpeakNg: (options: ESpeakNgOptions) => Promise<ESpeakNgModule>;

	export default ESpeakNg;
}
