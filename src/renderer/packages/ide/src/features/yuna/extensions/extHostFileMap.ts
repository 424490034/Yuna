/**
 * extHostFileMap — 已装扩展「磁盘文件 → 扩展宿主文件系统」的映射规则（纯逻辑）。
 *
 * 背景（Spike 发现点 2）：`registerFileUrl` 需要为扩展内**每个文件**提供宿主可读取的位置；
 * spike 用打包期 URL 生成，生产环境须由运行时提供。本模块只负责把「扩展内相对路径」
 * 映射为稳定的宿主内路径与虚拟文件 URI；文件内容不在注册阶段读取，由宿主按需 fetch。
 */

/** 扩展文件虚拟方案名（与 nodeServer 的扩展文件读取动作配对） */
export const EXT_FILE_SCHEME = 'yuna-extension';

/** 单条文件映射 */
export interface ExtFileMapping {
	/** 宿主内路径（`/` 开头，即扩展包根下的相对路径） */
	inner: string;
	/** 虚拟文件 URI（供 files 服务读取内容） */
	uri: string;
	/** 扩展内相对路径（POSIX，用于按路径取内容） */
	relative: string;
	/**
	 * 宿主可加载 URL（由运行时按扩展 id + 相对路径构造，指向 nodeServer 的按需读取端点）。
	 *
	 * 官方 `registerFileUrl` 内部把该 URL 登记为「静态浏览器地址」，宿主加载扩展代码或资源时
	 * 才 fetch 它；缺省时回落逻辑 URI（非浏览器环境）。地址不含内容，注册阶段不预读。
	 */
	hostUrl?: string;
}

/** 归一化扩展内相对路径（去掉首尾斜杠与反斜杠，统一为 POSIX 分隔符） */
export function normalizeExtensionRelativePath(relativePath: string): string {
	return relativePath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
}

/**
 * 剥离路径中的 `./` 段（官方 joinPath/URI 语义：`./` 段不改变目标位置）。
 *
 * 清单入口点常写作 `./dist/xxx.js`：不剥离会让 `registerFileUrl` 的登记路径带 `./` 前缀，
 * 与宿主按真实相对路径解析的资源请求（`/dist/xxx.js`）对不上，导致代码/资源读取 404。
 */
export function stripDotSegments(pathText: string): string {
	return pathText
		.replace(/\\/g, '/')
		.split('/')
		.filter((segment) => segment !== '.')
		.join('/');
}

/**
 * 构造扩展文件的虚拟 URI。
 *
 * 传入 `version` 时在 id 之后插入版本段：宿主文件系统按 URI 缓存内容，
 * 升级（版本目录变化）后 URI 随之变化，避免复用旧版本内容。
 * 宿主内路径（`inner`）不带版本段——它对应扩展包内的真实相对路径，由扩展清单引用。
 */
export function extensionFileUri(extensionId: string, relativePath: string, version?: string): string {
	const versionSegment = version ? `${normalizeExtensionRelativePath(version)}/` : '';
	return `${EXT_FILE_SCHEME}:///${extensionId}/${versionSegment}${normalizeExtensionRelativePath(relativePath)}`;
}

/**
 * 批量构造映射（按相对路径字典序稳定排序，便于断言与幂等注册）。
 * 空串与仅含分隔符的路径被丢弃（不可能对应真实文件）。
 */
export function buildExtensionFileMappings(
	extensionId: string,
	files: string[],
	version?: string
): ExtFileMapping[] {
	const seen = new Set<string>();
	const mappings: ExtFileMapping[] = [];
	for (const raw of files) {
		const relative = normalizeExtensionRelativePath(raw);
		if (!relative || seen.has(relative)) {
			continue;
		}
		seen.add(relative);
		mappings.push({
			inner: `/${relative}`,
			uri: extensionFileUri(extensionId, relative, version),
			relative,
		});
	}
	return mappings.sort((left, right) => left.relative.localeCompare(right.relative));
}
