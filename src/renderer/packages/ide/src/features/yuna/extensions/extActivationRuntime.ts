/**
 * extActivationRuntime — 激活运行时的进程内单例句柄。
 *
 * `extHostRuntime.startExtActivationRuntime()` 在宿主引导完成后创建运行时，并登记到本模块；
 * 命令执行、语言触发等跨模块调用方（命令面板、设置面板）通过本句柄取用，
 * 避免把运行时对象层层透传 props。
 */
import type { ExtActivationRuntime } from './extHostRuntime';

/** 当前激活运行时（宿主未引导或引导失败时为 null） */
let runtime: ExtActivationRuntime | null = null;

/** 登记激活运行时（宿主引导完成后调用） */
export function setExtActivationRuntime(next: ExtActivationRuntime | null): void {
	runtime = next;
}

/** 取当前激活运行时（未引导时返回 null，调用方需容忍） */
export function getExtActivationRuntime(): ExtActivationRuntime | null {
	return runtime;
}
