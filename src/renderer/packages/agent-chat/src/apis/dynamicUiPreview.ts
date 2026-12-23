// info dynamic-ui 外部查看 API：写临时 HTML 文件 + 用系统默认应用打开
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';

/** 临时文件创建结果（与主进程 createTemp handler 响应一致） */
export interface CreateTempFileResult {
	/** 是否创建成功 */
	success: boolean;
	/** 绝对文件路径 */
	filePath?: string;
	/** 文件名 */
	fileName?: string;
	/** 文件大小（字节） */
	fileSize?: number;
	/** 失败原因 */
	error?: string;
}

/** 临时文件创建请求体 */
interface CreateTempFileBody {
	/** 文本内容 */
	content: string;
	/** 可选扩展名（默认 .txt） */
	extension?: string;
	/** 可选文件名（不含扩展名） */
	fileName?: string;
}

/** 系统打开文件请求体 */
interface DesktopOpenFileBody {
	/** 文件绝对路径 */
	path: string;
}

/** 创建临时文件（nodeServer POST，手动触发） */
export const useCreateTempFile = () =>
	useRequest<{ data: CreateTempFileResult }, CreateTempFileBody>(
		{
			url: NodeIPCServerUrl.FileCreateTemp,
			method: 'post',
		},
		{ manual: true },
	);

/** 用系统默认应用打开文件（nodeServer POST，手动触发） */
export const useOpenDesktopFile = () =>
	useRequest<unknown, DesktopOpenFileBody>(
		{
			url: NodeIPCServerUrl.DesktopOpenFile,
			method: 'post',
		},
		{ manual: true },
	);
