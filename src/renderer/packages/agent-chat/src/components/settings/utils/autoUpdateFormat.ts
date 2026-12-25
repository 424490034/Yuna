/**
 * 自动更新展示工具：字节数格式化（供下载进度文案使用）。
 */

/** 将字节数格式化为可读文本 */
export const formatBytes = (bytes: number): string => {
	if (!Number.isFinite(bytes) || bytes <= 0) {
		return '0 B';
	}
	const units = ['B', 'KB', 'MB', 'GB'];
	const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
	const value = bytes / 1024 ** unitIndex;
	return `${Math.round(value * 100) / 100} ${units[unitIndex]}`;
};
