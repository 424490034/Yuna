/**
 * 命令通道 URL 文件系统测试断言助手：errno 精确断言（禁止 any 断言）。
 */
import { UrlFsError } from '../../types';

/**
 * 断言异步操作抛出指定 errno 的 UrlFsError。
 * @param operation 被测异步操作
 * @param code 期望的 errno 风格错误码
 */
export async function expectUrlFsCode(operation: Promise<unknown>, code: string): Promise<void> {
	let caught: unknown;
	let threw = false;
	try {
		await operation;
	} catch (error) {
		threw = true;
		caught = error;
	}
	if (!threw) throw new Error(`expected UrlFsError ${code}, but operation resolved`);
	if (!(caught instanceof UrlFsError)) throw new Error(`expected UrlFsError ${code}, got ${String(caught)}`);
	expect(caught.code).toBe(code);
}
