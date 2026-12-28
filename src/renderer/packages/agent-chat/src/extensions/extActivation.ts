/**
 * extActivation — 扩展激活触发引擎（P2-3）。
 *
 * 背景：b2 路线下扩展宿主与 IDE 自研编辑器各自管理文档模型，宿主不会自动感知
 * 「IDE 打开了某语言的文件」，因此 `onLanguage` / `onCommand` 不会自然触发。
 * 本模块把「IDE 侧事件 → 待激活扩展」的裁决收敛为可独立验证的纯逻辑：
 * 去重、`*` 总开关门禁、两侧 languageId 口径归一。
 *
 * 索引由主进程 `extManifest.indexActivationEvents` 构建（单一事实源），
 * 渲染层经 `extensions:activationIndex` 取回后交给本引擎消费。
 */
import { toMonacoLanguageId } from './extTextmateRegistry';

/**
 * 激活事件索引（与主进程 `extManifest.ExtActivationIndex` 同形）。
 * 两处定义需保持同步：主进程负责构建，渲染层负责消费。
 */
export interface ExtActivationIndex {
	/** 声明 `*` 的扩展 id（仅总开关开启时激活） */
	startup: string[];
	/** languageId → 扩展 id 列表 */
	byLanguage: Record<string, string[]>;
	/** commandId → 扩展 id 列表 */
	byCommand: Record<string, string[]>;
	/** 完整激活事件 → 扩展 id 列表（承载全部事件类型：onView / onNotebook / onStartupFinished 等） */
	byEvent: Record<string, string[]>;
}

/** 空索引（索引缺失或拉取失败时的兜底，保证调用方无需判空） */
export const EMPTY_ACTIVATION_INDEX: ExtActivationIndex = {
	startup: [],
	byLanguage: {},
	byCommand: {},
	byEvent: {},
};

/** 引擎构造参数 */
export interface ExtActivationEngineOptions {
	/** 激活事件索引 */
	index: ExtActivationIndex;
	/** `*` 启动激活总开关（对应设置 `editor.extensions.activateOnStartup`，默认关） */
	activateOnStartup?: boolean;
}

/** 激活触发引擎 */
export interface ExtActivationEngine {
	/** 打开某语言的文件：返回本次新触发激活的扩展 id（保持声明顺序） */
	onLanguage(languageId: string): string[];
	/**
	 * 打开某语言的文件：按「扩展声明的原始 languageId」分组返回待激活项。
	 *
	 * 官方 `activateByEvent` 按事件串原文精确匹配：声明 `onLanguage:typescriptreact` 的扩展
	 * 只能由原文事件触发，归一化事件（onLanguage:typescript）永远命中不了。故触发侧需要
	 * 原始事件名（event 字段为 `onLanguage:<声明原文>`）。
	 */
	onLanguageGrouped(languageId: string): Array<{ event: string; ids: string[] }>;
	/** 执行某命令：返回本次新触发激活的扩展 id */
	onCommand(commandId: string): string[];
	/** 启动激活：仅在总开关开启时返回声明 `*` 的扩展 id */
	onStartup(): string[];
	/** 更新启动激活总开关（运行期设置热更） */
	setActivateOnStartup(enabled: boolean): void;
	/** 触发任意完整激活事件（如 `onStartupFinished` / `onView:xxx`）：返回本次新触发激活的扩展 id */
	onEvent(event: string): string[];
	/** 已触发过激活的扩展 id（按首次触发顺序） */
	activated(): string[];
	/** 复位（宿主重启演练用） */
	reset(): void;
}

/** 创建激活触发引擎 */
export function createExtActivationEngine(options: ExtActivationEngineOptions): ExtActivationEngine {
	const index = options.index;
	// info 运行期可变：设置页切换启动激活后由同一引擎即时裁决，不重建已激活集合
	let activateOnStartup = options.activateOnStartup === true;
	/** 已触发激活的扩展 id（去重） */
	const activated = new Set<string>();

	/** 过滤出未激活的候选并登记（保持候选顺序，避免重复激活） */
	const takePending = (candidates: string[]): string[] => {
		const out: string[] = [];
		for (const id of candidates) {
			if (!activated.has(id)) {
				activated.add(id);
				out.push(id);
			}
		}
		return out;
	};

	return {
		onLanguage(languageId: string): string[] {
			// info 两侧 languageId 口径不一致（如 typescriptreact vs typescript），按 Monaco 口径归一后匹配
			const target = toMonacoLanguageId(languageId);
			const candidates: string[] = [];
			for (const [key, ids] of Object.entries(index.byLanguage)) {
				if (toMonacoLanguageId(key) === target) {
					candidates.push(...ids);
				}
			}
			return takePending(candidates);
		},
		onLanguageGrouped(languageId: string): Array<{ event: string; ids: string[] }> {
			// info 按声明原文分组并逐组去重：同组候选全部未激活才发射该事件（部分已激活会漏掉同组其余扩展）
			const target = toMonacoLanguageId(languageId);
			const groups: Array<{ event: string; ids: string[] }> = [];
			for (const [key, ids] of Object.entries(index.byLanguage)) {
				if (toMonacoLanguageId(key) !== target) {
					continue;
				}
				const pending = takePending(ids);
				if (pending.length > 0) {
					groups.push({ event: `onLanguage:${key}`, ids: pending });
				}
			}
			return groups;
		},
		onCommand(commandId: string): string[] {
			return takePending(index.byCommand[commandId] ?? []);
		},
		onStartup(): string[] {
			return activateOnStartup ? takePending(index.startup) : [];
		},
		setActivateOnStartup(enabled: boolean): void {
			activateOnStartup = enabled === true;
		},
		onEvent(event: string): string[] {
			return takePending(index.byEvent[event] ?? []);
		},
		activated(): string[] {
			return [...activated];
		},
		reset(): void {
			activated.clear();
		},
	};
}
