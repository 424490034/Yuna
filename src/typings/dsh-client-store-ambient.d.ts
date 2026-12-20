/**
 * dsh-client-ui-slots 源包仅引用 dsh-client-store 的类型契约；
 * 本机运行期由宿主等价的 client store 桥提供实现，此处补足类型检查依赖。
 */
declare module '@deepseek-ai/dsh-client-store' {
	/** 可订阅快照 */
	export interface ObservableSnapshot<T> {
		getSnapshot(): T;
		subscribe(listener: () => void): () => void;
	}

	/** 动作声明占位类型 */
	export type ActionsDecl = Record<string, unknown>;
	/** 预烘焙动作占位类型 */
	export type BakedActions<T = unknown> = T;
	/** 绑定动作占位类型 */
	export type BoundActions<T = unknown> = T extends { actions?: infer A } ? A : Record<string, unknown>;
	/** Store 定义器占位类型 */
	export type DefineStore<T = unknown> = T;
	/** 读取 Store 句柄 */
	export type HandleOf<T = unknown> = T extends { handle?: infer H } ? H : Record<string, unknown>;
	/** 可选快照选择器 */
	export type MaybeSnapshotSelectorHook<T> = SnapshotSelectorHook<T> | undefined;
	/** Store 属性注入面 */
	export type PropsStore<T = unknown> = T extends { props?: infer P extends object } ? P : object;
	/** 快照选择 Hook */
	export type SnapshotSelectorHook<T> = (() => T) & (<S>(selector: (snapshot: T) => S) => S);
	/** Store 声明占位类型 */
	export type StoreDecl = Record<string, unknown>;
	/** Store 工厂占位类型 */
	export type StoreFactory<T = unknown> = T;
	/** Store 句柄占位类型 */
	export type StoreHandle<T = unknown> = T;
	/** Store 实例占位类型 */
	export type StoreInstance<T = unknown> = T;
	/** Store 规格占位类型 */
	export type StoreSpec<T = unknown> = T;
}
