/**
 * 模型提供商备份文件读写：选择 JSON、校验内容、保存导出文件。
 */

import { axiosInstance } from '../../../../../config/setupAxios';
import type { TFunction } from '../../../../../../../agent-chat/src/i18n';
import {
	MODEL_PROVIDER_BACKUP_MAX_BYTES,
	createModelProviderBackupJson,
	parseModelProviderBackup,
	type ModelProviderBackupFileV1,
} from '../../../utils/modelProviderBackupFormat';

/** 文件接口返回的宽松对象 */
type FileApiBody = Record<string, unknown>;

/** 导入文件选择结果 */
export type PickModelProviderBackupResult =
	| { status: 'ok'; backup: ModelProviderBackupFileV1 }
	| { status: 'canceled' }
	| { status: 'error'; message: string };

/** 导出保存结果 */
export type SaveModelProviderBackupResult =
	| { status: 'saved' }
	| { status: 'canceled' }
	| { status: 'error'; message: string };

/** 去掉文件接口可能存在的 data 包装层 */
function unwrapFileApiBody(raw: unknown): FileApiBody {
	if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
		const record = raw as FileApiBody;
		if (typeof record.data === 'object' && record.data !== null && !Array.isArray(record.data)) {
			return record.data as FileApiBody;
		}
		return record;
	}
	return {};
}

/** 读取错误消息 */
function errorMessageOf(error: unknown): string {
	if (error instanceof Error && error.message) {
		return error.message;
	}
	return String(error);
}

/** 生成导出默认文件名（本地时间） */
export function backupFileName(now: Date = new Date()): string {
	const pad = (value: number): string => String(value).padStart(2, '0');
	return `yuna-model-providers-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.json`;
}

/**
 * 选择并读取模型提供商备份文件；取消返回 canceled，错误消息已本地化。
 */
export async function pickModelProviderBackupFile(t: TFunction): Promise<PickModelProviderBackupResult> {
	try {
		const selectResponse = await axiosInstance.post('/file/select', {
			title: t('settings.providerTransfer.importTitle'),
			multiSelections: false,
			filters: [{ name: 'JSON', extensions: ['json'] }],
		});
		const selectBody = unwrapFileApiBody(selectResponse?.data);
		if (selectBody.success !== true) {
			if (typeof selectBody.error === 'string' && selectBody.error.trim()) {
				return {
					status: 'error',
					message: t('settings.providerTransfer.importFailed', { message: selectBody.error }),
				};
			}
			return { status: 'canceled' };
		}
		const filePath = Array.isArray(selectBody.filePaths) ? String(selectBody.filePaths[0] ?? '') : '';
		if (!filePath) {
			return { status: 'error', message: t('settings.providerTransfer.readFailed') };
		}
		const readResponse = await axiosInstance.post('/notepad/read-file', { filePath });
		const readBody = unwrapFileApiBody(readResponse?.data);
		if (readBody.success !== true || typeof readBody.content !== 'string') {
			return {
				status: 'error',
				message:
					typeof readBody.error === 'string' && readBody.error.trim()
						? readBody.error
						: t('settings.providerTransfer.readFailed'),
			};
		}
		if (new TextEncoder().encode(readBody.content).length > MODEL_PROVIDER_BACKUP_MAX_BYTES) {
			return { status: 'error', message: t('settings.providerTransfer.tooLarge') };
		}
		let raw: unknown;
		try {
			raw = JSON.parse(readBody.content);
		} catch {
			return { status: 'error', message: t('settings.providerTransfer.invalidJson') };
		}
		const parsed = parseModelProviderBackup(raw);
		if (!parsed.ok) {
			return {
				status: 'error',
				message: t('settings.providerTransfer.importFailed', { message: parsed.error }),
			};
		}
		return { status: 'ok', backup: parsed.backup };
	} catch (error) {
		return {
			status: 'error',
			message: t('settings.providerTransfer.importFailed', { message: errorMessageOf(error) }),
		};
	}
}

/**
 * 通过系统保存对话框写出模型提供商备份；错误消息已本地化。
 */
export async function saveModelProviderBackupFile(
	backup: ModelProviderBackupFileV1,
	t: TFunction,
): Promise<SaveModelProviderBackupResult> {
	try {
		const response = await axiosInstance.post('/file/saveAs', {
			content: createModelProviderBackupJson(backup),
			defaultFileName: backupFileName(),
			filters: [{ name: 'JSON', extensions: ['json'] }],
		});
		const body = unwrapFileApiBody(response?.data);
		if (body.success === true) {
			return { status: 'saved' };
		}
		if (typeof body.error === 'string' && body.error.trim()) {
			return {
				status: 'error',
				message: t('settings.providerTransfer.exportFailed', { message: body.error }),
			};
		}
		return { status: 'canceled' };
	} catch (error) {
		return {
			status: 'error',
			message: t('settings.providerTransfer.exportFailed', { message: errorMessageOf(error) }),
		};
	}
}
