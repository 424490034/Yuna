/**
 * lspDocumentRouting — 文档到 LSP server 的归属路由。
 *
 * server 配置的 extensionToLanguage 键为「带前导点的小写扩展名」，与本目录配置加载口径相同。
 * 本模块据扩展名把文件路径归属到唯一 server；无匹配返回 null，调用方据此静默跳过（不报错）。
 *
 * 冲突取舍：四层合并按 serverId 覆盖，不同 serverId 声明同一扩展名时仍会并存，
 * 故此处按来源层优先级（dynamic > settings > builtin）择一，同层按 serverId 升序，保证结果稳定。
 */
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { isPathWithinRoot } from './lspNestedRoot';

/** 来源层优先级（数值大者优先；下载型为用户显式启用，优先于插件自动发现的配置） */
const SCOPE_PRIORITY: Readonly<Record<ScopedLspServerConfig['scope'], number>> = {
	dynamic: 3,
	downloaded: 2,
	settings: 1,
	builtin: 0,
};

/** 规范化扩展名（去空白 + 小写 + 补前导点） */
export function normalizeLspExtension(raw: string): string {
	const t = String(raw).trim().toLowerCase();
	return t.startsWith('.') ? t : `.${t}`;
}

/** 取路径的小写扩展名（含前导点）；无扩展名（含以点开头的文件名）返回空串 */
export function lspExtensionOfPath(filePath: string): string {
	const slash = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
	const base = slash >= 0 ? filePath.slice(slash + 1) : filePath;
	const dot = base.lastIndexOf('.');
	return dot > 0 ? base.slice(dot).toLowerCase() : '';
}

/** 路由结果：命中的 server 及其对该文件声明的语言 id */
export interface RoutedLspServer {
	/** server 唯一标识（合并表的键） */
	serverId: string;
	/** server 配置 */
	config: ScopedLspServerConfig;
	/** server 侧理解的语言 id（用于 initialize 与日志，不作为编辑器语言来源） */
	languageId: string;
	/** 是否仅承担诊断（语义查询仍由主服务器承接） */
	isLinter: boolean;
}

/** 收集声明了指定扩展名的 server 标识，按优先级降序、同层 id 升序返回 */
export function listLspServerIdsForExtension(
	servers: Record<string, ScopedLspServerConfig>,
	extension: string
): string[] {
	const ext = normalizeLspExtension(extension);
	return Object.keys(servers)
		.filter((id) => Object.keys(servers[id]!.extensionToLanguage).some((k) => normalizeLspExtension(k) === ext))
		.sort((a, b) => {
			const pa = SCOPE_PRIORITY[servers[a]!.scope];
			const pb = SCOPE_PRIORITY[servers[b]!.scope];
			return pa === pb ? a.localeCompare(b) : pb - pa;
		});
}

/** 按扩展名列出该文件的全部归属 server（主服务器在前，linter 在后） */
export function routeLspServers(
	servers: Record<string, ScopedLspServerConfig>,
	filePath: string
): RoutedLspServer[] {
	const ext = lspExtensionOfPath(filePath);
	if (!ext) {
		return [];
	}
	const routes = listLspServerIdsForExtension(servers, ext)
		// info 嵌套项目根只服务自身目录树；无 projectRoot 的配置保持全局路由
		.filter((serverId) => {
			const projectRoot = servers[serverId]?.projectRoot;
			return !projectRoot || isPathWithinRoot(filePath, projectRoot);
		})
		.map((serverId) => {
			const config = servers[serverId]!;
			const declared = Object.keys(config.extensionToLanguage).find((k) => normalizeLspExtension(k) === ext)!;
			return {
				serverId,
				config,
				languageId: config.extensionToLanguage[declared]!,
				isLinter: config.isLinter === true,
			};
		});
	// info 主服务器优先：无普通服务器时首个 linter 顶替主位，保证诊断之外仍有承接者
	const primary = routes.find((route) => !route.isLinter) ?? routes[0];
	return primary ? [primary, ...routes.filter((route) => route !== primary)] : [];
}

/** 选取处理该文件的主 server；无匹配返回 null */
export function routeLspServer(
	servers: Record<string, ScopedLspServerConfig>,
	filePath: string
): RoutedLspServer | null {
	return routeLspServers(servers, filePath)[0] ?? null;
}
