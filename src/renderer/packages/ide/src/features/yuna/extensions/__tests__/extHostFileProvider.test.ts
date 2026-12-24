/**
 * 扩展文件按需 provider 测试：断言「官方优先、未命中回落按需读取」这一消费者可见行为——
 * 已登记扩展资源在官方未命中时经 nodeServer 取到内容；范围外的路径仍上抛官方错误；
 * 官方命中的资源不触发按需读取；重复安装不重复包装。
 */
import {
	forgetDiskExtensionDir,
	registerDiskExtensionDir,
	registerExtDiskFileProvider,
	registerExtFileProvider,
	registerWorkspaceRoots,
	resetExtFileProviderForTest,
	resolveDiskExtensionFile,
	resolveWorkspaceFile,
} from '../../../../../../agent-chat/src/extensions/extHostFileProvider';
import type { ExtFileProviderDeps } from '../../../../../../agent-chat/src/extensions/extHostFileProvider';

/** 官方 provider 抛出的「不存在」错误码 */
const FILE_NOT_FOUND = 'FileNotFound';
/** 非目录错误码 */
const FILE_NOT_A_DIRECTORY = 'FileNotADirectory';

/** 官方 provider 错误（与官方 `FileSystemProviderError` 同形：带 code 的 Error + 静态 create） */
class MockFileSystemProviderError extends Error {
	/** 错误码 */
	readonly code: string;

	constructor(message: string, code: string) {
		super(message);
		this.code = code;
	}

	/** 按官方契约构造错误实例 */
	static create(message: string, code: string): MockFileSystemProviderError {
		return new MockFileSystemProviderError(message, code);
	}
}

// info 工厂在模块导入期即执行（早于本文件声明初始化），故各导出用 getter 惰性取值，避免 TDZ
jest.mock('@codingame/monaco-vscode-files-service-override', () => ({
	get FileSystemProviderError() {
		return MockFileSystemProviderError;
	},
	get FileSystemProviderErrorCode() {
		return { FileNotFound: FILE_NOT_FOUND, FileNotADirectory: FILE_NOT_A_DIRECTORY };
	},
	get FilePermission() {
		return { Readonly: 1 };
	},
	get FileType() {
		return { File: 1, Directory: 2 };
	},
}));

/** 官方 provider 各方法的调用记录（断言「官方优先」与幂等包装） */
const officialCalls: { stat: string[]; readdir: string[]; readFile: string[] } = { stat: [], readdir: [], readFile: [] };
/** 官方 provider 已登记（命中）的资源路径 → 内容字节 */
const officialContent = new Map<string, Uint8Array>();

/** 官方 provider 收到的资源形态（两种 scheme 的 URI 最小面） */
interface FakeResource {
	/** URI 路径 */
	path: string;
	/** URI authority（`extension-file://<id>` 的扩展 id；`file` 方案为空） */
	authority?: string;
	/** 平台文件路径（`file` 方案可用时优先） */
	fsPath?: string;
}

/** 官方 provider（方法在原型上，与生产实现同形：补丁绑定原型方法后以实例属性覆盖） */
class FakeOfficialProvider {
	/** 官方 stat：仅命中已登记资源，其余按 FileNotFound 抛错 */
	async stat(resource: FakeResource): Promise<{ type: number; ctime: number; mtime: number; size: number }> {
		officialCalls.stat.push(resource.path);
		const content = officialContent.get(resource.path);
		if (!content) {
			throw MockFileSystemProviderError.create(`not registered: ${resource.path}`, FILE_NOT_FOUND);
		}
		return { type: 1, ctime: 0, mtime: 0, size: content.byteLength };
	}

	/** 官方 readdir：未命中按 FileNotFound 抛错 */
	async readdir(resource: FakeResource): Promise<[string, number][]> {
		officialCalls.readdir.push(resource.path);
		throw MockFileSystemProviderError.create(`not registered: ${resource.path}`, FILE_NOT_FOUND);
	}

	/** 官方 readFile：未命中按 FileNotFound 抛错 */
	async readFile(resource: FakeResource): Promise<Uint8Array> {
		officialCalls.readFile.push(resource.path);
		const content = officialContent.get(resource.path);
		if (!content) {
			throw MockFileSystemProviderError.create(`not registered: ${resource.path}`, FILE_NOT_FOUND);
		}
		return content;
	}
}

/** `extension-file` 与 `file` 两个方案的官方 provider 实例 */
const officialProviders: Record<string, FakeOfficialProvider | undefined> = {
	'extension-file': new FakeOfficialProvider(),
	file: new FakeOfficialProvider(),
};

jest.mock('@codingame/monaco-vscode-api', () => ({
	getService: async () => ({
		getProvider: (scheme: string) => officialProviders[scheme],
	}),
	IFileService: { toString: () => 'IFileService' },
}));

/** 按需读取调用记录（断言回落确实经 nodeServer 路径解析） */
const statPathCalls: Array<{ id: string; relative: string }> = [];
/** 扩展文件字节（按 id/相对路径给出，缺失即不存在） */
const rpcFiles = new Map<string, string>();
/** 原始 fetch 备份（用例结束后还原，避免影响其它测试文件） */
const originalFetch = global.fetch;

/** 构造按需读取依赖：statPath 按 rpcFiles 判定存在性，fileUrl 指向测试用端点 */
function createDeps(): ExtFileProviderDeps {
	return {
		statPath: async (id, relative) => {
			statPathCalls.push({ id, relative });
			const key = `${id}/${relative}`;
			if (rpcFiles.has(key)) {
				return { exists: true, isDirectory: false, size: rpcFiles.get(key)?.length ?? 0, children: [] };
			}
			return { exists: false, isDirectory: false, size: 0, children: [] };
		},
		fileUrl: (id, relative) => `http://test/extension-file?id=${id}&path=${relative}`,
	};
}

describe('扩展文件按需 provider', () => {
	beforeEach(() => {
		resetExtFileProviderForTest();
		officialCalls.stat.length = 0;
		officialCalls.readdir.length = 0;
		officialCalls.readFile.length = 0;
		officialContent.clear();
		statPathCalls.length = 0;
		rpcFiles.clear();
		officialProviders.file = new FakeOfficialProvider();
		officialProviders['extension-file'] = new FakeOfficialProvider();
		// info 按需读取走 nodeServer 原始字节端点：以 fetch 打桩替代网络，断言取到的字节即内容
		global.fetch = jest.fn(async (url: string) => {
			const parsed = new URL(String(url));
			const key = `${parsed.searchParams.get('id')}/${parsed.searchParams.get('path')}`;
			if (!rpcFiles.has(key)) {
				return { ok: false, arrayBuffer: async () => new ArrayBuffer(0) };
			}
			const bytes = new TextEncoder().encode(rpcFiles.get(key));
			return { ok: true, arrayBuffer: async () => bytes.buffer };
		}) as unknown as typeof fetch;
	});

	afterEach(() => {
		global.fetch = originalFetch;
	});

	it('解析磁盘资源：落在已登记安装目录内归一命中，范围外返回 null', () => {
		registerDiskExtensionDir('demo.ext', 'D:\\ext\\demo.ext\\1.0.0');
		// info 归一：URI 路径（正斜杠 + 盘符小写）与平台路径（反斜杠）都指向同一目录
		expect(resolveDiskExtensionFile({ path: '/d:/ext/demo.ext/1.0.0/syntaxes/a.json' })).toEqual({
			id: 'demo.ext',
			relative: 'syntaxes/a.json',
		});
		expect(resolveDiskExtensionFile({ path: '/x', fsPath: 'D:\\ext\\demo.ext\\1.0.0\\package.json' })).toEqual({
			id: 'demo.ext',
			relative: 'package.json',
		});
		expect(resolveDiskExtensionFile({ path: '/d:/ext/demo.ext/1.0.0' })).toEqual({ id: 'demo.ext', relative: '' });
		// info 范围外（工作区文件、同前缀的兄弟目录）一律不归属本能力
		expect(resolveDiskExtensionFile({ path: '/d:/code/me/proj/src/a.ts' })).toBeNull();
		expect(resolveDiskExtensionFile({ path: '/d:/ext/demo.ext/1.0.0-other/a.json' })).toBeNull();
		// info 注销后不再命中
		forgetDiskExtensionDir('demo.ext');
		expect(resolveDiskExtensionFile({ path: '/d:/ext/demo.ext/1.0.0/a.json' })).toBeNull();
	});

	it('磁盘扩展资源：官方未命中时回落按需读取，取到内容与 stat', async () => {
		registerDiskExtensionDir('demo.ext', 'D:\\ext\\demo.ext\\1.0.0');
		rpcFiles.set('demo.ext/syntaxes/a.json', '{"scope":"demo"}');
		await registerExtDiskFileProvider(createDeps());
		const provider = officialProviders.file as FakeOfficialProvider;

		const bytes = await provider.readFile({ path: '/d:/ext/demo.ext/1.0.0/syntaxes/a.json' });
		expect(new TextDecoder().decode(bytes)).toBe('{"scope":"demo"}');
		expect(statPathCalls).toEqual([{ id: 'demo.ext', relative: 'syntaxes/a.json' }]);

		const stat = await provider.stat({ path: '/d:/ext/demo.ext/1.0.0/syntaxes/a.json' });
		expect(stat).toEqual({ type: 1, ctime: 0, mtime: 0, size: 16, permissions: 1 });
	});

	it('磁盘扩展资源：范围外路径仍上抛官方错误（不回落、不掩盖）', async () => {
		registerDiskExtensionDir('demo.ext', 'D:\\ext\\demo.ext\\1.0.0');
		rpcFiles.set('demo.ext/a.ts', 'x');
		await registerExtDiskFileProvider(createDeps());
		const provider = officialProviders.file as FakeOfficialProvider;

		await expect(provider.readFile({ path: '/d:/code/me/proj/src/a.ts' })).rejects.toMatchObject({
			code: FILE_NOT_FOUND,
		});
		expect(statPathCalls).toHaveLength(0);
	});

	it('官方已命中的资源优先返回，不触发按需读取', async () => {
		registerDiskExtensionDir('demo.ext', 'D:\\ext\\demo.ext\\1.0.0');
		rpcFiles.set('demo.ext/a.json', 'rpc');
		officialContent.set('/d:/ext/demo.ext/1.0.0/a.json', new TextEncoder().encode('official'));
		await registerExtDiskFileProvider(createDeps());
		const provider = officialProviders.file as FakeOfficialProvider;

		const bytes = await provider.readFile({ path: '/d:/ext/demo.ext/1.0.0/a.json' });
		expect(new TextDecoder().decode(bytes)).toBe('official');
		expect(statPathCalls).toHaveLength(0);
	});

	it('重复安装只包装一次（官方 provider 不被层层包裹）', async () => {
		registerDiskExtensionDir('demo.ext', 'D:\\ext\\demo.ext\\1.0.0');
		rpcFiles.set('demo.ext/a.json', 'rpc');
		await registerExtDiskFileProvider(createDeps());
		await registerExtDiskFileProvider(createDeps());
		const provider = officialProviders.file as FakeOfficialProvider;

		await provider.readFile({ path: '/d:/ext/demo.ext/1.0.0/a.json' });
		expect(officialCalls.readFile).toHaveLength(1);
	});

	it('extension-file 方案：官方未命中时按 authority + 相对路径回落', async () => {
		rpcFiles.set('demo.ext/out/extension.js', 'module.exports = 1;');
		await registerExtFileProvider(createDeps());
		const provider = officialProviders['extension-file'] as FakeOfficialProvider;

		const bytes = await provider.readFile({ authority: 'demo.ext', path: '/1.0.0/out/extension.js' });
		expect(new TextDecoder().decode(bytes)).toBe('module.exports = 1;');
		expect(statPathCalls).toEqual([{ id: 'demo.ext', relative: 'out/extension.js' }]);
	});

	it('取不到官方 provider 时保持原样（不抛出、资源仍不可读）', async () => {
		officialProviders.file = undefined;
		await expect(registerExtDiskFileProvider(createDeps())).resolves.toBeUndefined();
	});

	describe('工作区文件解析（file:// 回落边界）', () => {
	it('落在已登记工作区根内归一命中，越界 / 未登记返回 null', () => {
		registerWorkspaceRoots(['D:\\code\\me\\app']);
		expect(resolveWorkspaceFile({ path: '/d:/code/me/app/src/a.ts' })).toEqual({
			id: '',
			relative: '',
			source: 'workspace',
			absPath: 'd:/code/me/app/src/a.ts',
		});
		expect(resolveWorkspaceFile({ path: '/x', fsPath: 'D:\\code\\me\\app\\src\\a.ts' })).toEqual({
			id: '',
			relative: '',
			source: 'workspace',
			absPath: 'D:\\code\\me\\app\\src\\a.ts',
		});
		// info 越界（工作区外）与未登记工作区一律不归属本能力
		expect(resolveWorkspaceFile({ path: '/d:/code/me/other/a.ts' })).toBeNull();
		registerWorkspaceRoots([]);
		expect(resolveWorkspaceFile({ path: '/d:/code/me/app/src/a.ts' })).toBeNull();
	});

	it('工作区回落：注入了工作区读取依赖时，官方未命中经工作区端点取字节', async () => {
		registerWorkspaceRoots(['D:\\code\\me\\app']);
		const wsFiles = new Map<string, string>([['D:\\code\\me\\app\\src\\a.ts', 'ws-bytes']]);
		const deps: ExtFileProviderDeps = {
			...createDeps(),
			statWorkspaceFile: async (abs) =>
				wsFiles.has(abs)
					? { exists: true, isDirectory: false, size: wsFiles.get(abs)?.length ?? 0, children: [] }
					: { exists: false, isDirectory: false, size: 0, children: [] },
			workspaceFileUrl: (abs) => `http://test/workspace-file?path=${encodeURIComponent(abs)}`,
		};
		global.fetch = jest.fn(async (url: string) => {
			const parsed = new URL(String(url));
			const abs = parsed.searchParams.get('path') ?? '';
			if (!wsFiles.has(abs)) {
				return { ok: false, arrayBuffer: async () => new ArrayBuffer(0) };
			}
			return { ok: true, arrayBuffer: async () => new TextEncoder().encode(wsFiles.get(abs)).buffer };
		}) as unknown as typeof fetch;
		await registerExtDiskFileProvider(deps);
		const provider = officialProviders.file as FakeOfficialProvider;

		const bytes = await provider.readFile({ path: '/x', fsPath: 'D:\\code\\me\\app\\src\\a.ts' });
		expect(new TextDecoder().decode(bytes)).toBe('ws-bytes');
	});
	});
});
