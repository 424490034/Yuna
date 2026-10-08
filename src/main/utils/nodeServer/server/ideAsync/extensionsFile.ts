/**
 * extensionsFile — 扩展文件原始字节（GET /ide/extensions/file）。
 *
 * 扩展宿主为 web 宿主：注册阶段只登记「文件 → URL」指针，真正加载扩展代码或读取资源时
 * 由宿主按需 fetch 该 URL。本端点从磁盘读出字节并直接回写（不做 JSON 包装、不做 base64），
 * 使扩展文件不再需要整批预读并序列化进渲染进程（懒加载，避免巨型扩展堵塞首屏）。
 *
 * 与扩展管理 RPC（POST /ide/extensions/rpc）分开：GET 无需请求体，且响应是二进制原文。
 */
import { app } from 'electron';
import type { LogicFuncProps } from '../../router';
import { readExtensionFileRaw } from '../../../aiRuntime/ide/extensions/extInstallService';

type Props = LogicFuncProps<unknown, unknown>;

/** 取查询参数中的非空字符串（缺失、空白或非字符串返回 null） */
function queryString(value: unknown): string | null {
	if (typeof value !== 'string') {
		return null;
	}
	return value.trim().length > 0 ? value : null;
}

/** GET /ide/extensions/file?id=<扩展 id>&path=<扩展内相对路径> */
export default async function (props: Props): Promise<void> {
	const req = props.requestBody;
	const res = props.responseBody;
	const id = queryString(req.query.id);
	const relativePath = queryString(req.query.path);
	if (!id || !relativePath) {
		res.status(400).json({ ok: false, error: 'invalid-query' });
		return;
	}
	try {
		const file = await readExtensionFileRaw(id, relativePath, { userDataDir: app.getPath('userData') });
		// info 注册表可被外部改动，扩展内容随安装/卸载变化，故禁用缓存避免宿主取到旧版本
		res.setHeader('Cache-Control', 'no-store');
		res.setHeader('Content-Type', file.mimeType);
		res.status(200).send(file.buffer);
	} catch (error) {
		res.status(404).json({ ok: false, error: error instanceof Error ? error.message : String(error) });
	}
}
