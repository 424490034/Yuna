/**
 * lspRegistrationBus — 服务器动态能力注册事件的缓冲与分发。
 *
 * 握手期到达的注册事件可能早于订阅者登记，先缓冲、订阅时补发，避免文件监听
 * 等能力因时序丢失。
 */
import type { LspCapabilityRegistration, LspRegistrationListener } from './lspSessionTypes';

/** 动态能力注册事件总线 */
export class LspRegistrationBus {
	/** 注册监听器 */
	private readonly registrationListeners = new Set<LspRegistrationListener>();
	/** 注销监听器 */
	private readonly unregistrationListeners = new Set<LspRegistrationListener>();
	/** 未订阅时的注册缓冲 */
	private readonly pendingRegistrations: LspCapabilityRegistration[] = [];
	/** 未订阅时的注销缓冲 */
	private readonly pendingUnregistrations: LspCapabilityRegistration[] = [];

	/** 订阅注册事件；已缓冲事件在订阅时补发 */
	onRegistration(listener: LspRegistrationListener): () => void {
		this.registrationListeners.add(listener);
		this.pendingRegistrations.splice(0).forEach((registration) => listener(registration));
		return () => this.registrationListeners.delete(listener);
	}

	/** 订阅注销事件；已缓冲事件在订阅时补发 */
	onUnregistration(listener: LspRegistrationListener): () => void {
		this.unregistrationListeners.add(listener);
		this.pendingUnregistrations.splice(0).forEach((registration) => listener(registration));
		return () => this.unregistrationListeners.delete(listener);
	}

	/** 分发注册事件 */
	emitRegistration(registration: LspCapabilityRegistration): void {
		if (this.registrationListeners.size === 0) {
			this.pendingRegistrations.push(registration);
			return;
		}
		for (const listener of this.registrationListeners) {
			listener(registration);
		}
	}

	/** 分发注销事件 */
	emitUnregistration(registration: LspCapabilityRegistration): void {
		if (this.unregistrationListeners.size === 0) {
			this.pendingUnregistrations.push(registration);
			return;
		}
		for (const listener of this.unregistrationListeners) {
			listener(registration);
		}
	}

	/** 清空监听器与缓冲 */
	clear(): void {
		this.registrationListeners.clear();
		this.unregistrationListeners.clear();
		this.pendingRegistrations.length = 0;
		this.pendingUnregistrations.length = 0;
	}
}
