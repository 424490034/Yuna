import type {
	AgentFilePreviewKind,
	AgentFilePreviewUnsupportedReason,
} from '../../../../../agent-chat/src/hooks/useAgentFileReview';
import { AGENT_FILE_PREVIEW_RANGE_CHUNK_BYTES } from '../../../../../agent-chat/src/hooks/useAgentFileRangePreview';

/** 旧文本预览接口单次读取上限（1.5MB）：小文件与回退路径沿用 */
const AGENT_FILE_PREVIEW_MAX_TEXT_BYTES = 1_500_000;

/** 预览 shell（挂载后必有 invoke） */
type PreviewShell = NonNullable<Window['yunaShell']>;

/** 首窗口读取结果（供预览状态直接消费） */
export type AgentFilePreviewWindowResult = {
	content: string;
	previewKind: AgentFilePreviewKind;
	fileSize?: number;
	unsupportedReason: AgentFilePreviewUnsupportedReason | null;
	imageUrl?: string;
	readError: string | null;
	truncated: boolean;
	nextOffset?: number;
	totalBytes?: number;
};

/** fs:readTextPreview 响应形状（仅声明消费端字段） */
type SafeTextPreviewReadResult =
	| {
			ok: true;
			canReadText: true;
			content: string;
			fileSize?: number;
			previewKind?: AgentFilePreviewKind;
			truncated?: boolean;
			bytesRead?: number;
			totalBytes?: number;
			encoding?: string;
	  }
	| {
			ok: true;
			canReadText: false;
			content?: string;
			fileSize?: number;
			previewKind?: AgentFilePreviewKind;
			unsupportedReason?: AgentFilePreviewUnsupportedReason;
			imageUrl?: string;
			totalBytes?: number;
	  }
	| {
			ok?: false;
			error?: string;
	  };

/** fs:readFileRange 响应形状（仅声明消费端字段） */
type RangeReadResponse = {
	ok?: boolean;
	error?: string;
	content?: string;
	bytesRead?: number;
	totalBytes?: number;
	size?: number;
	truncated?: boolean;
	binary?: boolean;
	canReadText?: boolean;
	nextOffset?: number;
};

/** fs:stat 响应形状（仅声明消费端字段） */
type StatResponse = {
	ok?: boolean;
	isFile?: boolean;
	size?: number;
	mtimeMs?: number;
	error?: string;
};

/** 空读取结果（失败兜底时复用） */
function emptyWindowResult(readError: string | null): AgentFilePreviewWindowResult {
	return {
		content: '',
		previewKind: 'text',
		fileSize: undefined,
		unsupportedReason: null,
		imageUrl: undefined,
		readError,
		truncated: false,
		nextOffset: undefined,
		totalBytes: undefined,
	};
}

/** 读取文件字节大小（探测失败返回 undefined，交由旧接口兜底） */
async function readFileSize(
	shell: PreviewShell,
	relPath: string,
	rootKey: string | undefined
): Promise<number | undefined> {
	try {
		const response = (await shell.invoke('fs:stat', relPath, {
			...(rootKey ? { rootKey } : {}),
		})) as StatResponse | null;
		if (response?.ok && typeof response.size === 'number') {
			return response.size;
		}
	} catch {
		// 探测失败静默回落旧接口
	}
	return undefined;
}

/** 旧文本预览接口（1.5MB 上限）：小文件与失败回退共用 */
async function readTextPreviewWindow(
	shell: PreviewShell,
	relPath: string,
	rootKey: string | undefined
): Promise<AgentFilePreviewWindowResult> {
	try {
		const fileResult = (await shell.invoke('fs:readTextPreview', relPath, {
			maxBytes: AGENT_FILE_PREVIEW_MAX_TEXT_BYTES,
			...(rootKey ? { rootKey } : {}),
		})) as SafeTextPreviewReadResult;
		if (!fileResult.ok) {
			return emptyWindowResult(fileResult.error ?? 'Unable to read file preview.');
		}
		const fileSize = fileResult.fileSize;
		const totalBytes =
			typeof fileResult.totalBytes === 'number' ? fileResult.totalBytes : fileResult.fileSize;
		if (fileResult.canReadText) {
			return {
				content: fileResult.content,
				previewKind: fileResult.previewKind ?? 'text',
				fileSize,
				unsupportedReason: null,
				imageUrl: undefined,
				readError: null,
				truncated: fileResult.truncated === true,
				nextOffset:
					typeof fileResult.bytesRead === 'number' ? fileResult.bytesRead : undefined,
				totalBytes,
			};
		}
		return {
			content: '',
			previewKind: fileResult.previewKind ?? 'text',
			fileSize,
			unsupportedReason: fileResult.unsupportedReason ?? 'unsupported-type',
			imageUrl: typeof fileResult.imageUrl === 'string' ? fileResult.imageUrl : undefined,
			readError: null,
			truncated: false,
			nextOffset: undefined,
			totalBytes,
		};
	} catch (err) {
		return emptyWindowResult(err instanceof Error ? err.message : String(err));
	}
}

/** 大文件字节区间首窗口（offset 0 + 有界长度），失败返回 null 交回旧接口 */
async function readRangeWindow(
	shell: PreviewShell,
	relPath: string,
	rootKey: string | undefined
): Promise<AgentFilePreviewWindowResult | null> {
	try {
		const response = (await shell.invoke('fs:readFileRange', relPath, {
			offset: 0,
			length: AGENT_FILE_PREVIEW_RANGE_CHUNK_BYTES,
			...(rootKey ? { rootKey } : {}),
		})) as RangeReadResponse | null;
		if (!response || response.ok !== true) {
			return null;
		}
		const fileSize = typeof response.totalBytes === 'number' ? response.totalBytes : response.size;
		if (response.binary === true || response.canReadText === false) {
			return {
				content: '',
				previewKind: 'binary',
				fileSize,
				unsupportedReason: 'unsupported-type',
				imageUrl: undefined,
				readError: null,
				truncated: false,
				nextOffset: undefined,
				totalBytes: fileSize,
			};
		}
		const nextOffset =
			typeof response.nextOffset === 'number'
				? response.nextOffset
				: typeof response.bytesRead === 'number'
					? response.bytesRead
					: undefined;
		return {
			content: typeof response.content === 'string' ? response.content : '',
			previewKind: response.truncated === true ? 'large' : 'text',
			fileSize,
			unsupportedReason: null,
			imageUrl: undefined,
			readError: null,
			truncated: response.truncated === true,
			nextOffset,
			totalBytes: fileSize,
		};
	} catch {
		return null;
	}
}

/** 参数对象（超过三个字段用对象入参） */
type ReadWindowParams = {
	shell: PreviewShell;
	relPath: string;
	rootKey?: string;
	/** 需要完整文本（审阅 diff/快照比对）时跳过区间首窗口，避免截断影响差异计算 */
	preferFullText?: boolean;
};

/**
 * 读取文件预览首窗口：大文件（超过单块字节数）直接走字节区间，
 * 小文件与探测/区间读取失败时回退旧文本预览接口，小文件不产生续读请求。
 * 审阅 diff 场景需要完整文本，固定走旧接口以免截断内容参与差异比对。
 */
export async function readAgentFilePreviewWindow({
	shell,
	relPath,
	rootKey,
	preferFullText = false,
}: ReadWindowParams): Promise<AgentFilePreviewWindowResult> {
	if (preferFullText) {
		return readTextPreviewWindow(shell, relPath, rootKey);
	}
	const size = await readFileSize(shell, relPath, rootKey);
	if (typeof size === 'number' && size > AGENT_FILE_PREVIEW_RANGE_CHUNK_BYTES) {
		const ranged = await readRangeWindow(shell, relPath, rootKey);
		if (ranged) {
			return ranged;
		}
	}
	return readTextPreviewWindow(shell, relPath, rootKey);
}
