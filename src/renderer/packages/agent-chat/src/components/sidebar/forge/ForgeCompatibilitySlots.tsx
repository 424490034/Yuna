/** IDE Git 面板与 diff 卡片上的 Forge 插件扩展出口。 */
import { useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { PluginSlotOutlet } from '../../../extensions/PluginSlotOutlet';
import { pluginSlotRegistry, resolvePluginSlotTitle } from '../../../extensions/pluginSlotsCore';
import {
  dshForgeReviewComments,
  getDshForgeChangesCompatibilityService,
  type DshForgeAnnotationSource,
  type DshForgeChangesTarget,
  type DshForgeLineAnnotation,
} from '../../../extensions/dshRuntime/dshForgeCompatibility';
import { getDshUiWorkspaceService } from '../../../extensions/dshRuntime/dshUiWorkspaceService';
import type { TFunction } from '../../../i18n';

function usePluginSlotRevision(): number {
  return useSyncExternalStore(
    pluginSlotRegistry.subscribe,
    pluginSlotRegistry.getVersion,
    pluginSlotRegistry.getVersion,
  );
}

/** Git 面板中的本地变更评审卡：仅在实际有插件贡献时出现。 */
export function ForgeReviewExtensionCard({
  t,
  sessionId,
  workspaceRoot,
}: {
  readonly t: TFunction;
  readonly sessionId: string | null;
  readonly workspaceRoot: string | null;
}): ReactNode {
  const revision = usePluginSlotRevision();
  const service = getDshForgeChangesCompatibilityService();
  const activeTarget = useSyncExternalStore(
    service.activeChangeTarget.subscribe,
    service.activeChangeTarget.getSnapshot,
    service.activeChangeTarget.getSnapshot,
  );
  const target = activeTarget?.sessionId === sessionId && activeTarget.source.kind === 'change'
    ? activeTarget
    : null;
  const changeUrl = activeTarget?.sessionId === sessionId && activeTarget.source.kind === 'change'
    ? activeTarget.source.url
    : null;
  const hasContent = useMemo(() => {
    void revision;
    return pluginSlotRegistry.list('forge.change-request.card.actions').length > 0
      || pluginSlotRegistry.list('forge.review.conversation').length > 0;
  }, [revision]);
  if (!sessionId || !target || !changeUrl || !hasContent) return null;
  const headline = resolvePluginSlotTitle(
    pluginSlotRegistry.listSingle('forge.review.conversation')?.meta,
  )?.trim() || '变更评审';
  const context = { threadId: sessionId, workspaceRoot, activeWorkflowId: null, t };
  return (
    <section className="ref-settings-mcp-servers" data-forge-review-card>
      <h2 className="ref-settings-mcp-servers-title">{headline}</h2>
      <PluginSlotOutlet
        slotId="forge.change-request.card.actions"
        context={context}
        ownerProps={{
          url: changeUrl,
          ref: null,
          headSha: null,
          state: null,
        }}
      />
      <PluginSlotOutlet
        slotId="forge.review.conversation"
        context={context}
        ownerProps={{
          headline,
          onWorkspaceSelected: async (workspaceId: string, adopt: (created: string) => void): Promise<void> => {
            const service = getDshUiWorkspaceService();
            const created = await service.connectWorkspace(workspaceId);
            adopt(created);
            service.openSession(created);
          },
        }}
      />
    </section>
  );
}

function AnnotationSourceView({
  source,
  target,
  path,
  t,
}: {
  readonly source: DshForgeAnnotationSource;
  readonly target: DshForgeChangesTarget;
  readonly path: string;
  readonly t: TFunction;
}): ReactNode {
  const observable = useMemo(() => source.observe(target), [source, target]);
  const annotationsByPath = useSyncExternalStore(
    observable.subscribe,
    observable.getSnapshot,
    observable.getSnapshot,
  );
  const annotations = annotationsByPath.get(path) ?? [];
  return annotations.map((annotation: DshForgeLineAnnotation) => (
    <PluginSlotOutlet
      key={`${source.id}:${annotation.key}`}
      slotId="forge.diff.line.annotation"
      context={{ threadId: target.sessionId, workspaceRoot: null, activeWorkflowId: null, t }}
      entryKey={source.id}
      only={source.id}
      ownerProps={{ target, path, annotation }}
    />
  ));
}

/** 单个 diff 文件下的评论操作和逐行注释贡献。 */
export function ForgeDiffExtensionPanel({
  t,
  sessionId,
  path,
  startLine,
  endLine,
  digest,
}: {
  readonly t: TFunction;
  readonly sessionId: string | null;
  readonly path: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly digest: string;
}): ReactNode {
  const revision = usePluginSlotRevision();
  const service = getDshForgeChangesCompatibilityService();
  const sources = useSyncExternalStore(
    service.annotationSources.subscribe,
    service.annotationSources.getSnapshot,
    service.annotationSources.getSnapshot,
  );
  const comments = useSyncExternalStore(
    dshForgeReviewComments.subscribe,
    dshForgeReviewComments.getSnapshot,
    dshForgeReviewComments.getSnapshot,
  );
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const target = useMemo<DshForgeChangesTarget | null>(
    () => sessionId ? { sessionId, source: { kind: 'local' } } : null,
    [sessionId],
  );
  const selection = useMemo(
    () => ({ path, side: 'R' as const, startLine, endLine }),
    [endLine, path, startLine],
  );
  const hasCommentActions = useMemo(() => {
    void revision;
    return pluginSlotRegistry.list('forge.diff.comment.actions').length > 0;
  }, [revision]);
  if (!sessionId || !target || (!hasCommentActions && sources.length === 0)) return null;
  const submit = (deliver: (body: string) => Promise<string | undefined>): void => {
    if (busy || !text.trim()) return;
    setBusy(true);
    setError('');
    void deliver(text.trim()).then((failure) => {
      if (failure) {
        setError(failure);
        return;
      }
      dshForgeReviewComments.add({ sessionId, path, side: 'R', startLine, endLine, body: text.trim() });
      setText('');
    }).catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : String(cause));
    }).finally(() => setBusy(false));
  };
  const pathComments = comments.filter((comment) => comment.sessionId === sessionId && comment.path === path);
  return (
    <div data-forge-diff-extensions data-digest={digest}>
      {sources.map((source) => (
        <AnnotationSourceView key={source.id} source={source} target={target} path={path} t={t} />
      ))}
      {hasCommentActions ? (
        <div data-forge-comment-actions>
          <textarea
            className="ref-settings-search-textarea"
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-label="评审意见"
            placeholder="输入评审意见"
            rows={2}
          />
          <PluginSlotOutlet
            slotId="forge.diff.comment.actions"
            context={{ threadId: sessionId, workspaceRoot: null, activeWorkflowId: null, t }}
            ownerProps={{
              target,
              selection,
              empty: text.trim().length === 0,
              busy,
              send: submit,
            }}
          />
          <button
            type="button"
            className="ref-settings-plugins-marketplace-action-btn"
            disabled={busy || !text.trim()}
            onClick={() => submit(async () => undefined)}
          >
            添加评审意见
          </button>
          {error ? <div role="alert">{error}</div> : null}
        </div>
      ) : null}
      {pathComments.length > 0 ? (
        <ul data-forge-comments>
          {pathComments.map((comment) => <li key={comment.id}>{comment.body}</li>)}
        </ul>
      ) : null}
    </div>
  );
}