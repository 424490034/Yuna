import type { TFunction } from '../../../i18n/types';

/** 平台 shell 接口（仅取非空形态） */
type ShellApi = NonNullable<Window['yunaShell']>;

/** 系统绝对路径定位返回结构 */
type RevealInvokeResult = {
	/** 是否成功 */
	ok?: boolean;
	/** 失败原因（错误码或系统错误信息） */
	error?: string;
};

/** 绝对路径定位调用结果 */
export type RevealPathOutcome = {
	/** 是否成功打开目标位置 */
	ok: boolean;
	/** 失败原因 */
	error?: string;
};

/**
 * 调用主进程绝对路径定位通道并规范化失败结果
 * @param shell 平台 shell
 * @param targetPath 目标绝对路径
 * @returns 规范化后的定位结果
 */
export async function invokeRevealAbsolutePath(
	shell: ShellApi,
	targetPath: string,
): Promise<RevealPathOutcome> {
	// info 空路径直接拒绝，避免无意义的跨进程调用
	const trimmed = targetPath.trim();
	if (!trimmed) {
		return { ok: false, error: 'invalid-path' };
	}
	try {
		const result = (await shell.invoke('shell:revealAbsolutePath', trimmed)) as RevealInvokeResult;
		// info 主进程显式失败必须回传，禁止吞掉错误伪装成功
		if (!result?.ok) {
			return { ok: false, error: result?.error || 'reveal-failed' };
		}
		return { ok: true };
	} catch (error) {
		return { ok: false, error: error instanceof Error ? error.message : String(error) };
	}
}

/**
 * 将定位失败原因映射为界面可读文案
 * @param t 翻译函数
 * @param error 失败原因
 * @returns 本地化错误文案
 */
export function resolveRevealErrorText(t: TFunction, error?: string): string {
	// info 目标不存在给出明确指引，其余错误附原始详情便于排查
	if (error === 'path-not-found') {
		return t('settings.revealPathNotFound');
	}
	if (error === 'invalid-path') {
		return t('settings.revealInvalidPath');
	}
	if (error && error !== 'reveal-failed') {
		return `${t('settings.revealFailed')}: ${error}`;
	}
	return t('settings.revealFailed');
}
