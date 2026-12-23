/**
 * extDiagnosticsBridge — 扩展宿主诊断桥的补链（方案 b 根治）。
 *
 * 背景：官方 mainThreadDiagnostics 顾客（随 extensions-service-override 进场，宿主启动时
 * 由 extensionHostManager 自动实例化）依赖 `IUriIdentityService`；该服务的官方默认注册
 * 位于 missing-services 副作用模块，本仓库从未加载 → 顾客实例化时解析失败，被宿主管理器
 * 按扩展粒度静默吞掉（error 日志后继续），表现为「宿主侧诊断永不落到主编辑器」
 * （tsserver / eslint 诊断均无波浪线，probe-tslf-live 实测）。
 *
 * 修复口径：在宿主服务初始化前，把官方 `UriIdentityService` 实现注册进同一服务注册表。
 * 服务集合与主编辑器同口径（standalone 服务集合），顾客写入的 markers 即编辑器渲染源。
 * 注册失败仅降级为告警（维持既有「诊断缺失但不阻断 IDE」的可用性口径）。
 */

/** 幂等标记：注册表为进程级静态，重复注册同一标识会抛 already registered */
let installed = false;

/** 本次会话诊断桥是否装配成功（供运行态验证与调用方判断） */
export function isExtDiagnosticsBridgeInstalled(): boolean {
	return installed;
}

/**
 * 装配诊断桥：注册 UriIdentityService 官方实现（幂等；失败降级为告警不抛出）。
 *
 * 动态导入根包：官方包为 ESM，jest 下由单测边界 mock；导出面缺失（mock 不全）或
 * 注册抛错时按「未装配」处理——诊断缺失但不影响 IDE 其余能力。
 */
export async function installExtDiagnosticsBridge(): Promise<boolean> {
	if (installed) {
		return true;
	}
	try {
		const api = await import('@codingame/monaco-vscode-api');
		// info 注册面齐全性检查：mock 环境（单测）只提供部分导出，缺任一即视为不可装配
		if (
			typeof api.registerSingleton !== 'function' ||
			!api.InstantiationType ||
			!api.IUriIdentityService ||
			!api.UriIdentityService
		) {
			console.warn('[ext-host] 诊断桥装配跳过：官方 API 缺少服务注册面');
			return false;
		}
		api.registerSingleton(api.IUriIdentityService, api.UriIdentityService, api.InstantiationType.Delayed);
		installed = true;
		return true;
	} catch (error) {
		// info 重复注册或服务集合未就绪时降级：扩展诊断缺失，但不阻断宿主初始化
		console.warn('[ext-host] 诊断桥装配失败（扩展诊断可能无法显示）:', error);
		return false;
	}
}

/** 供测试与重载场景复位内部状态（生产不调用） */
export function resetExtDiagnosticsBridgeForTest(): void {
	installed = false;
}
