/**
 * attachment://<N> 协议 handler：调用会话的图片附件定位。
 *
 * 规范 URI（attachment://<N>，剥 query/hash）与会话注册列表按字符串全等
 * 匹配；resolve 返回文本说明（不含图片字节），真实图片由 read 经 locate
 * （返回源文件路径，file backing）走文件管道按图片渲染。
 * 无 promptDoc：该 scheme 仅由发出它的工具文档化（刻意设计）。
 * spec.imageQuestion 声明由读路径消费：读目标经
 * ideLocalUrlCore.splitImageQuestionTarget 剥 `?q=` 转视觉模型问答。
 */
import type {
	InternalResource,
	InternalUrl,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
} from './ideUrlRouterTypes';

/**
 * 规范 attachment://<N> 形态（剥 query/hash）。
 * @param url 已解析 URL
 * @returns 规范 URI
 */
function attachmentUri(url: InternalUrl): string {
	return `attachment://${url.rawHost}${url.rawPathname ?? ''}`;
}

/**
 * attachment:// 协议 handler。
 */
export class IdeAttachmentUrlHandler implements ProtocolHandler {
	readonly scheme = 'attachment';
	readonly spec: SchemeSpec = {
		backing: 'file',
		selectors: 'none',
		immutable: true,
		imageQuestion: true,
	};

	/**
	 * 解析附件元数据（文本说明；图片本身经 locate 走文件管道）。
	 * 错误语义：工具级用户可读失败以 Error 上抛，文案给出可用 URI 与补救指引，
	 * 路由器/工具链按 Error 传播至模型。
	 * @param url 已解析 URL
	 * @param context 调用方上下文（attachments 注入）
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		const uri = attachmentUri(url);
		const attachments = context?.attachments ?? [];
		const attachment = attachments.find((entry) => entry.uri === uri);
		if (!attachment) {
			const availableUris = attachments.map((entry) => entry.uri).join(', ') || 'none';
			throw new Error(
				`Could not resolve image attachment '${uri}'. Available attachment URIs: ${availableUris}. Use one of the listed attachment URIs, or attach an image first when none are available.`,
			);
		}
		const label = attachment.label ?? '会话图片附件';
		const content = `${label}: ${attachment.mimeType} image attachment stored at ${attachment.sourcePath ?? '（无源文件）'}`;
		return {
			url: uri,
			content,
			contentType: 'text/plain',
			size: Buffer.byteLength(content, 'utf-8'),
			sourcePath: attachment.sourcePath,
		};
	}

	/**
	 * 定位附件源文件（read 图片渲染管道入口）。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @returns 源文件路径；未命中 null
	 */
	async locate(url: InternalUrl, context?: ResolveContext): Promise<string | null> {
		const uri = attachmentUri(url);
		const attachments = context?.attachments ?? [];
		return attachments.find((entry) => entry.uri === uri)?.sourcePath ?? null;
	}
}
