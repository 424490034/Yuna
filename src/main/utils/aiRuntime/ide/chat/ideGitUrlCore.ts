/**
 * git:// 协议 handler：只读 Git 状态/历史/diff/修订文件。
 *
 * 依赖工作区根（context.cwd）内可用的 git CLI；大 patch 溢出到会话
 * `local://<N>.log`，未提供会话 local 根时降级为仅统计并提示按 `?path=` 收窄。
 */
import * as fs from 'node:fs/promises';

import { defaultGitRunner, type GitRunner } from './ideGitRunnerCore';
import { parseGitUrl } from './ideGitUrlParseCore';
import { renderGitResource, type GitRenderOptions } from './ideGitUrlRenderCore';
import { createLocalSpillAllocator, spillUrl } from './localSpillCore';
import { resolveLocalOptions, resolveLocalRoot } from './ideLocalUrlCore';
import type {
  InternalResource,
  InternalUrl,
  ProtocolHandler,
  ResolveContext,
  SchemeHost,
  SchemeSpec,
} from './ideUrlRouterTypes';

/** git:// 文档面 */
const GIT_PROMPT_DOC = [
  'git:// — 只读 Git 资源：`git://status?untracked=no|normal|all&path=<p>` 工作树状态；',
  '`git://log[/<rev>|<a..b>]?limit=<n>&path=<p>&grep=<text>` 提交历史；',
  '`git://diff[/staged|/unstaged|<base>|<a..b>|<a...b>]?stat=1&path=<p>` 差异（大 patch 落 local://<N>.log）；',
  '`git://show/<rev>:<path>` 指定修订处的文件或目录内容；裸 `git://` 为概览。',
].join('\n');

/**
 * 基于会话 local 根构建 patch 溢出写入器。
 * @param context 调用上下文
 * @returns 写入器；无会话 local 根时 undefined
 */
function buildSpillWriter(context?: ResolveContext): GitRenderOptions['spill'] {
  const options = resolveLocalOptions(context);
  if (!options) return undefined;
  const allocator = createLocalSpillAllocator(resolveLocalRoot(options));
  return async (content: string): Promise<string> => {
    const { id, path } = allocator.reserve();
    await fs.writeFile(path, content, 'utf8');
    return spillUrl(id);
  };
}

/** git:// 协议 handler */
export class IdeGitUrlHandler implements ProtocolHandler {
  readonly scheme = 'git';
  readonly spec: SchemeSpec = { backing: 'virtual', selectors: 'lines', immutable: false };

  /** Git 执行器（单测注入；缺省走 git CLI） */
  readonly #runner: GitRunner;

  /**
   * @param runner Git 执行器（测试注入用）
   */
  constructor(runner: GitRunner = defaultGitRunner) {
    this.#runner = runner;
  }

  /** 文档面：只读 Git 资源语法 */
  promptDoc(_host: SchemeHost): string | undefined {
    return GIT_PROMPT_DOC;
  }

  /**
   * 解析 git:// 资源。
   * @param url 已解析 URL
   * @param context 调用上下文（cwd 唯一定位仓库）
   * @returns 资源
   */
  async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
    const cwd = context?.cwd;
    if (!cwd) throw new Error('git:// requires an active workspace root');
    const parsed = parseGitUrl(url);
    const spill = buildSpillWriter(context);
    const content = await renderGitResource(this.#runner, cwd, parsed, {
      ...(context?.signal ? { signal: context.signal } : {}),
      ...(spill ? { spill } : {}),
    });
    return {
      url: url.href,
      content,
      contentType: 'text/markdown',
      size: Buffer.byteLength(content, 'utf-8'),
    };
  }
}
