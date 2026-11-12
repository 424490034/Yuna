/**
 * 扫描存储适配器：把既有扫描库函数收敛为可注入契约。
 *
 * 根目录由调用方按工作区派生项目隔离根，避免跨项目串读。
 */
import {
	getSecurityScanBundle,
	listSecurityScans,
	registerSecurityScan,
} from '../ideSecurityScanStoreCore';
import type { SecurityScanStoreAdapter } from './types';

/**
 * 创建扫描存储适配器。
 * @param root 项目隔离的扫描库根
 * @returns 存储适配器
 */
export function createSecurityScanStoreAdapter(root: string): SecurityScanStoreAdapter {
	return {
		register: (input) => registerSecurityScan(input, root),
		list: () => listSecurityScans(root),
		get: (id) => getSecurityScanBundle(id, root),
	};
}
