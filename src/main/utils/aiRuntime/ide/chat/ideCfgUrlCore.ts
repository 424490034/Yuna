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
import { cfgDeepEqual, renderCfgLeaf, renderCfgTree, resolveCfgSegments } from './ideCfgRenderCore';
import { resolveCfgWrite } from './ideCfgApprovalCore';
import { allSettings } from '../settings/settingsRegistryCore';
import { getSessionSettings } from '../settings/sessionOverridesCore';
import { resolvePromptText } from '../prompts/builtinPromptCatalog';

// info cfg:// 内置 fallback 文案（目录缺失时的兜底；正文与 urlscheme/url-cfg.md 一致）
const FALLBACK_CFG_PROMPT_DOC = [
  'cfg://：设置项读写；仅当用户询问或要求修改设置时使用。`cfg://<命名空间>` 读子树（含中间命名空间行），`cfg://<命名空间>/<键>` 读单条（值/类型/默认值/来源层）。',
  '写 `cfg://<路径>/<键>`（内容为新值）仅会话生效，`…/save` 持久化到全局配置；所有写需用户审批（可选仅本次放行 / 本会话内同类写不再询问 / 拒绝；未响应按错误处理并继续推进，不再重试）。session-only 写成功后询问用户是否需要 /save 持久化；实际生效值被更高优先级层遮蔽时会一并告知实际生效值。',
].join('\n');

// info 解析 cfg:// 文档面文案：内置提示词目录优先，缺条目回退内置文本
function resolveCfgPromptDoc(): string {
  try {
    return resolvePromptText('url.cfg')?.text ?? FALLBACK_CFG_PROMPT_DOC;
  } catch {
    return FALLBACK_CFG_PROMPT_DOC;
  }
}

// info cfg:// system 段文档面（数据源 = urlscheme/url-cfg.md）
const CFG_PROMPT_DOC = resolveCfgPromptDoc();

// info 取调用会话的分层设置（按 threadId 隔离；读路径缺省 '' 桶——会话视图惰性自建，无审批副作用）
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

  // info 解析 cfg URL 为树/单条文本（details.cfg 携带 path/count/modified 供转录卡片渲染）
  async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
    const settings = settingsFor(context);
    const target = parseCfgUrl(url.rawHref ?? url.href);
    const { path, leaf, members } = resolveCfgSegments(target?.segments ?? []);
    const sections: string[] = [];
    // info 叶子非默认计入 modified（深比较，键序不敏感）
    let modified = 0;
    if (leaf) {
      // info 非凭证字符串支持 !cmd 命令值解析（失败回退默认值）；凭证只脱敏不执行
      const resolvedValue = leaf.isCredential ? undefined : await settings.resolve(leaf);
      sections.push(
        leaf.isCredential
          ? renderCfgLeaf(settings, leaf)
          : renderCfgLeaf(settings, leaf, { value: resolvedValue }),
      );
      if (!cfgDeepEqual(settings.get(leaf), leaf.default)) {
        modified += 1;
      }
    }
    if (members.length > 0) {
      const tree = renderCfgTree(settings, members, path);
      sections.push(tree.text);
      modified += tree.modified;
    }
    const content = sections.join('\n\n');
    return {
      url: url.href,
      content,
      contentType: 'text/plain',
      size: Buffer.byteLength(content, 'utf-8'),
      details: { cfg: { path, count: members.length + (leaf ? 1 : 0), modified } },
    };
  }

  // info 写单条设置（session-only 或 /save，经审批门；结果带结构化 details.cfg）
  async write(url: InternalUrl, content: string, context?: WriteContext): Promise<InternalWriteResult | void> {
    const target = parseCfgUrl(url.rawHref ?? url.href);
    if (!target || target.segments.length === 0) {
      throw new Error('cfg:// writes require a single setting: `cfg://<path>/<key>`');
    }
    const { leaf } = resolveCfgSegments(target.segments);
    if (!leaf) {
      throw new Error(`cfg:// writes require a single setting (got namespace): ${target.segments.join('.')}`);
    }
    // info 写路径 fail-closed：session override 与审批 grant 均按线程隔离，无会话不落写
    const threadId = context?.session?.threadId;
    if (!threadId) {
      throw new Error('cfg:// requires a calling session.');
    }
    const settings = getSessionSettings(threadId);
    const result = await resolveCfgWrite({
      threadId,
      handle: leaf,
      value: leaf.parse(content),
      save: target.save,
      settings,
      settingsApproval: context?.settingsApproval === true,
      // info 执行策略「总是允许」时与其它审批一致直接放行（无需弹卡）
      autoApprove: context?.alwaysAllow === true,
      taskDepth: context?.taskDepth ?? 0,
      // info 轮次中止信号：审批等待随轮次结束结算，不悬挂审批卡
      signal: context?.signal,
      // info /save 持久化：写入全局层即落盘到 electron-store 真源
      applyPersist: (handle, value) => settings.set(handle, value, 'global'),
    });
    // info declined 为非错误结果（NEVER-retry 语义在文案中）；timeout 已由审批层抛错
    return {
      content: [{ type: 'text', text: result.message }],
      details: {
        cfg: {
          path: leaf.id,
          save: target.save,
          previous: result.previous,
          value: result.value,
          outcome: result.outcome,
          ...(result.effective !== undefined ? { effective: result.effective } : {}),
        },
      },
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
