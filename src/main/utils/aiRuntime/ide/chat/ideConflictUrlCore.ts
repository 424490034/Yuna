// info conflict:// handler：读取登记冲突块（整块/单侧）+ splice 写解析
import type {
  InternalResource,
  InternalUrl,
  InternalWriteResult,
  ProtocolHandler,
  ResolveContext,
  SchemeSpec,
  WriteContext,
} from './ideUrlRouterTypes';
import { readConflictUri, writeConflictUri } from './ideConflictUriCore';

// info 取调用会话线程 id（冲突登记按线程隔离）
function callerThreadId(context: ResolveContext | WriteContext | undefined): string {
  return context?.session?.threadId ?? (context as ResolveContext | undefined)?.sessionId ?? '';
}

// info conflict:// 冲突块读写 handler
export class IdeConflictUrlHandler implements ProtocolHandler {
  // info scheme 名
  readonly scheme = 'conflict';

  // info 消费契约（虚拟 backing + 无选择器 + handler verbatim 写；可解析，非只读）
  readonly spec: SchemeSpec = {
    backing: 'virtual',
    selectors: 'none',
    immutable: false,
    // info verbatim：`conflict://*` per-id 指令头必须原样传递，不剥 hashline 前缀
    write: { via: 'handler', payload: 'verbatim', scope: 'workspace', tier: () => 'write' },
  };

  // info 解析 conflict URL 为登记块文本
  async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
    const region = readConflictUri(callerThreadId(context), url.rawHref ?? url.href);
    return {
      url: url.href,
      content: region.text,
      contentType: 'text/plain',
      size: Buffer.byteLength(region.text, 'utf-8'),
      sourcePath: region.absolutePath,
      shape: 'value',
    };
  }

  // info 写 conflict URL（单块 splice / `conflict://*` 批量）
  async write(url: InternalUrl, content: string, context?: WriteContext): Promise<InternalWriteResult | void> {
    const result = await writeConflictUri(callerThreadId(context), url.rawHref ?? url.href, content);
    return {
      content: [{ type: 'text', text: result.text }],
      ...(result.resolvedPath ? { details: { resolvedPath: result.resolvedPath } } : {}),
    };
  }
}
