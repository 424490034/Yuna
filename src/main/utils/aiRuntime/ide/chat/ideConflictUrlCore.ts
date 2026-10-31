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

  // info 消费契约（虚拟 backing + 行选择器 + handler verbatim 写；可解析，非只读）
  readonly spec: SchemeSpec = {
    backing: 'virtual',
    // info 行选择器：`conflict://<N>:5-20` 按 content 切片（首行为源行号标注，载荷自次行起）
    selectors: 'lines',
    immutable: false,
    // info verbatim：`conflict://*` per-id 指令头必须原样传递，派发层不剥 hashline 前缀
    // info （剥离在 handler 内部完成，剥掉会吃掉与行号前缀同形的 `<id>:` 指令头）
    write: { via: 'handler', payload: 'verbatim', scope: 'workspace', tier: () => 'write' },
  };

  /**
   * 解析 conflict URL 为登记块文本。
   * 先按该块所在文件对账（行漂移跟随、消失块退役）再渲染。
   * 首行为源行号偏移标注（载荷 N 行自 <path>#<startLine> 起），模型据此与文件行号对照。
   * @param url 已解析 URL
   * @param context 调用方上下文
   * @returns 登记块资源
   */
  async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
    const region = await readConflictUri(callerThreadId(context), url.rawHref ?? url.href);
    // info 载荷行数（末行空串不计）
    const parts = region.text.split('\n');
    const lineCount = parts[parts.length - 1] === '' ? parts.length - 1 : parts.length;
    // info 首行偏移标注：载荷首行对应源文件 startLine，选择器仍相对 content 计算
    const header = `[conflict://${lineCount} lines from ${region.absolutePath}#${region.startLine}]`;
    const content = `${header}\n${region.text}`;
    return {
      url: url.href,
      content,
      contentType: 'text/plain',
      size: Buffer.byteLength(content, 'utf-8'),
      sourcePath: region.absolutePath,
      // info 载荷首行对应的源文件行号（标注行随 content 首行给出偏移）
      sourceStartLine: region.startLine,
    };
  }

  /**
   * 写 conflict URL（单块 splice / `conflict://*` 批量）。
   * @param url 已解析 URL
   * @param content 模型原始写内容
   * @param context 写上下文（cwd/signal 透传）
   * @returns 写结果（批量部分失败时 isError 置位）
   */
  async write(url: InternalUrl, content: string, context?: WriteContext): Promise<InternalWriteResult | void> {
    const result = await writeConflictUri({
      threadId: callerThreadId(context),
      rawHref: url.rawHref ?? url.href,
      content,
      cwd: context?.cwd,
      signal: context?.signal,
    });
    return {
      content: [{ type: 'text', text: result.text }],
      ...(result.resolvedPath ? { details: { resolvedPath: result.resolvedPath } } : {}),
      ...(result.isError ? { isError: true } : {}),
    };
  }
}
