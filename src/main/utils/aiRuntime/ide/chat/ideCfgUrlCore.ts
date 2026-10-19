// info cfg:// handler：设置视图读（树/单条）+ 写审批 + 补全 + 文档面
import type {
  InternalUrl,
  InternalResource,
  InternalWriteResult,
  ProtocolHandler,
  ResolveContext,
  SchemeHost,
  SchemeSpec,
  UrlCompletion,
  WriteContext,
} from './ideUrlRouterTypes';
import { parseCfgUrl } from './ideCfgParseCore';
import { renderCfgLeaf, renderCfgTree, resolveCfgSegments } from './ideCfgRenderCore';
import { resolveCfgWrite } from './ideCfgApprovalCore';
import { allSettings } from '../settings/settingsRegistryCore';
import { getSessionSettings } from '../settings/sessionOverridesCore';

// info cfg:// system 段文档面
const CFG_PROMPT_DOC =
  '`cfg://`: settings; ONLY when the user asks about/to change them. `cfg://<ns>` namespace; `cfg://<ns>/<key>` value/type/default/source; write sets session-only, `…/save` persists; writes need user approval (unanswered → error, move on).';

// info 取调用会话的分层设置（按 threadId 隔离）
function settingsFor(context?: ResolveContext) {
  const threadId = context?.session?.threadId ?? context?.sessionId ?? '';
  return getSessionSettings(threadId);
}

// info cfg:// 设置视图 handler
export class IdeCfgUrlHandler implements ProtocolHandler {
  // info scheme 名
  readonly scheme = 'cfg';

  // info 消费契约（虚拟只读 backing + handler 写）
  readonly spec: SchemeSpec = {
    backing: 'virtual',
    selectors: 'lines',
    immutable: true,
    write: { via: 'handler', payload: 'verbatim', scope: 'workspace', tier: () => 'write' },
  };

  // info 解析 cfg URL 为树/单条文本
  async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
    const settings = settingsFor(context);
    const target = parseCfgUrl(url.rawHref ?? url.href);
    const { path, leaf, members } = resolveCfgSegments(target?.segments ?? []);
    const sections: string[] = [];
    if (leaf) {
      sections.push(renderCfgLeaf(settings, leaf));
    }
    if (members.length > 0) {
      sections.push(renderCfgTree(settings, members, path).text);
    }
    const content = sections.join('\n\n');
    return { url: url.href, content, contentType: 'text/plain', size: Buffer.byteLength(content, 'utf-8') };
  }

  // info 写单条设置（session-only 或 /save，经审批门）
  async write(url: InternalUrl, content: string, context?: WriteContext): Promise<InternalWriteResult | void> {
    const target = parseCfgUrl(url.rawHref ?? url.href);
    if (!target || target.segments.length === 0) {
      throw new Error('cfg:// writes require a single setting: `cfg://<path>/<key>`');
    }
    const { leaf } = resolveCfgSegments(target.segments);
    if (!leaf) {
      throw new Error(`cfg:// writes require a single setting (got namespace): ${target.segments.join('.')}`);
    }
    const resolveContext = context as ResolveContext | undefined;
    const settings = settingsFor(resolveContext);
    const result = await resolveCfgWrite({
      threadId: context?.session?.threadId,
      handle: leaf,
      value: leaf.parse(content),
      save: target.save,
      settings,
      settingsApproval: resolveContext?.settingsApproval === true,
      // info 执行策略「总是允许」时与其它审批一致直接放行（无需弹卡）
      autoApprove: resolveContext?.alwaysAllow === true,
      taskDepth: resolveContext?.taskDepth ?? 0,
      // info /save 持久化：写入全局层即落盘到 electron-store 真源
      applyPersist: (handle, value) => settings.set(handle, value, 'global'),
    });
    return {
      content: [{ type: 'text', text: result.message }],
      isError: result.outcome === 'declined' || result.outcome === 'timeout',
    };
  }

  // info 补全：全量设置项（点分转斜杠）
  async complete(): Promise<UrlCompletion[]> {
    return allSettings().map((setting) => {
      const description = setting.definition.description;
      return { value: setting.id.replaceAll('.', '/'), ...(description ? { description } : {}) };
    });
  }

  // info 文档面：仅可审批写操作的会话可见
  promptDoc(host: SchemeHost): string | undefined {
    return host.settingsApproval ? CFG_PROMPT_DOC : undefined;
  }
}
