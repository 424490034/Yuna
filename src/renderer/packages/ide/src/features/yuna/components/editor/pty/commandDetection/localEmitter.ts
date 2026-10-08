/**
 * localEmitter：终端命令检测模块的本地事件与 Disposable 底座。
 * 提供最小事件订阅与释放语义，供检测模块内部复用，
 * 避免引入与渲染层无关的整套框架依赖。
 */

/** 事件监听器 */
export type Listener<T> = (event: T) => void;

/** 可释放对象 */
export interface IDisposable {
	dispose(): void;
}

/** 事件订阅入口 */
export interface Event<T> {
	(listener: Listener<T>): IDisposable;
}

/** 可释放集合：统一释放，已释放后再加入立即释放，避免泄漏 */
export class DisposableStore implements IDisposable {
	/** 已登记的可释放对象 */
	private readonly items = new Set<IDisposable>();

	/** 是否已释放 */
	private disposed = false;

	/** 登记一个可释放对象；集合已释放时立即释放它并返回 */
	add<T extends IDisposable>(item: T): T {
		if (this.disposed) {
			item.dispose();
			return item;
		}
		this.items.add(item);
		return item;
	}

	/** 释放并清空全部对象；单个释放失败不影响其余 */
	dispose(): void {
		if (this.disposed) {
			return;
		}
		this.disposed = true;
		for (const item of this.items) {
			try {
				item.dispose();
			} catch {
				/* 单个释放失败不影响其余 */
			}
		}
		this.items.clear();
	}
}

/** 事件发射器：持有监听器集合，fire 时逐个通知 */
export class Emitter<T> implements IDisposable {
	/** 监听器集合 */
	private readonly listeners = new Set<Listener<T>>();

	/** 是否已释放 */
	private disposed = false;

	/** 订阅入口（对外暴露的 Event） */
	readonly event: Event<T> = (listener: Listener<T>): IDisposable => {
		if (this.disposed) {
			return { dispose: () => undefined };
		}
		this.listeners.add(listener);
		return {
			dispose: () => {
				this.listeners.delete(listener);
			},
		};
	};

	/** 通知全部监听器；单个监听器异常不阻断其余 */
	fire(data: T): void {
		if (this.disposed) {
			return;
		}
		// info 复制一份迭代：监听器回调中可能增删订阅
		for (const listener of [...this.listeners]) {
			try {
				listener(data);
			} catch {
				/* 单个监听器异常不影响其余 */
			}
		}
	}

	/** 释放：清空监听器 */
	dispose(): void {
		this.disposed = true;
		this.listeners.clear();
	}
}
