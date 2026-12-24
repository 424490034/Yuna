/** IDE 现有 Git/评审界面的 DSH Forge 兼容数据层。 */
import { createSnapshotStore, type ObservableSnapshot, type SnapshotStore } from './dshClientStoreBridge';
import { getDshCurrentSessionSource } from './dshUiWorkspaceService';

export type DshForgeChangesSource = { readonly kind: 'local' } | { readonly kind: 'change'; readonly url: string };

export interface DshForgeChangesTarget {
  readonly sessionId: string;
  readonly source: DshForgeChangesSource;
}

export interface DshForgeLineAnnotation {
  readonly key: string;
  readonly place: { readonly side: 'L' | 'R'; readonly startLine: number; readonly endLine: number } | 'file';
  readonly digest?: string;
  readonly version: string | number;
}

export interface DshForgeAnnotationSource {
  readonly id: string;
  readonly order?: number;
  observe(target: DshForgeChangesTarget): ObservableSnapshot<ReadonlyMap<string, readonly DshForgeLineAnnotation[]>>;
}

export interface DshForgeLensDescription {
  readonly id: string;
  readonly title: () => string;
  readonly order?: number;
}

export interface DshForgeReviewComment {
  readonly id: string;
  readonly sessionId: string;
  readonly path: string;
  readonly side: 'L' | 'R';
  readonly startLine: number;
  readonly endLine: number;
  readonly body: string;
  readonly createdAt: number;
}

/** 请求 IDE 切换到当前会话的 Git 评审面板。 */
export const DSH_FORGE_OPEN_CHANGES_EVENT = 'yuna:dsh:forge-open-changes';

const PREFIX = 'dsh-resource://forge-changes/';

export function dshForgeChangesAddress(target: DshForgeChangesTarget): string {
  const session = `${PREFIX}${encodeURIComponent(target.sessionId)}/`;
  return target.source.kind === 'local'
    ? `${session}local`
    : `${session}change/${encodeURIComponent(target.source.url)}`;
}

export function parseDshForgeChangesAddress(address: string): DshForgeChangesTarget | undefined {
  if (!address.startsWith(PREFIX)) return undefined;
  const [session = '', kind, url, ...rest] = address.slice(PREFIX.length).split('/');
  if (!session || rest.length > 0) return undefined;
  try {
    if (kind === 'local' && url === undefined) {
      return { sessionId: decodeURIComponent(session), source: { kind: 'local' } };
    }
    if (kind === 'change' && url) {
      return { sessionId: decodeURIComponent(session), source: { kind: 'change', url: decodeURIComponent(url) } };
    }
    return undefined;
  } catch {
    return undefined;
  }
}

class OrderedForgeEntries<T extends { readonly id: string; readonly order?: number }> {
  private entries: readonly T[] = [];
  private readonly listeners = new Set<() => void>();

  getSnapshot = (): readonly T[] => this.entries;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  add(entry: T): () => void {
    if (!entry.id) throw new Error('forgeChanges registration id must not be empty');
    if (this.entries.some((item) => item.id === entry.id)) {
      throw new Error(`forgeChanges registration "${entry.id}" is already registered`);
    }
    this.publish([...this.entries, entry].sort((left, right) => (left.order ?? 0) - (right.order ?? 0)));
    return () => this.publish(this.entries.filter((item) => item !== entry));
  }

  private publish(next: readonly T[]): void {
    if (next.length === this.entries.length && next.every((item, index) => item === this.entries[index])) return;
    this.entries = next;
    for (const listener of [...this.listeners]) listener();
  }
}

/** 官方 ForgeChangesService 的 IDE 兼容面。 */
export class DshForgeChangesCompatibilityService {
  private readonly lensEntries = new OrderedForgeEntries<DshForgeLensDescription>();
  private readonly annotationEntries = new OrderedForgeEntries<DshForgeAnnotationSource>();
  readonly lenses = { getSnapshot: this.lensEntries.getSnapshot, subscribe: this.lensEntries.subscribe };
  readonly annotationSources = {
    getSnapshot: this.annotationEntries.getSnapshot,
    subscribe: this.annotationEntries.subscribe,
  };
  readonly extensions: ObservableSnapshot<null> = {
    getSnapshot: () => null,
    subscribe: () => () => undefined,
  };
  private readonly activeChangeStore: SnapshotStore<DshForgeChangesTarget | null> = createSnapshotStore(null, { flush: 'sync' });
  readonly activeChangeTarget: ObservableSnapshot<DshForgeChangesTarget | null> = {
    getSnapshot: this.activeChangeStore.getSnapshot,
    subscribe: this.activeChangeStore.subscribe,
  };
  readonly kinds = { changes: 'forge-changes' };

  address(target: DshForgeChangesTarget): string {
    return dshForgeChangesAddress(target);
  }

  parse(address: string): DshForgeChangesTarget | undefined {
    return parseDshForgeChangesAddress(address);
  }

  describeLens(description: DshForgeLensDescription): () => void {
    return this.lensEntries.add(description);
  }

  registerAnnotations(source: DshForgeAnnotationSource): () => void {
    return this.annotationEntries.add(source);
  }

  open(target: DshForgeChangesTarget, params?: { readonly path?: string; readonly lens?: string }): void {
    const current = getDshCurrentSessionSource().getSnapshot().sessionId;
    if (current !== target.sessionId) {
      throw new Error(`forgeChanges.open: session ${target.sessionId} is not the current IDE session`);
    }
    this.activeChangeStore.set(target.source.kind === 'change' ? target : null);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(DSH_FORGE_OPEN_CHANGES_EVENT, {
        detail: { target, params },
      }));
    }
  }
}

const forgeChangesService = new DshForgeChangesCompatibilityService();

export function getDshForgeChangesCompatibilityService(): DshForgeChangesCompatibilityService {
  return forgeChangesService;
}

/** IDE 内保存的简易评审评论；用于原评论操作槽的完整 send 生命周期。 */
class DshForgeReviewCommentStore {
  private readonly store: SnapshotStore<readonly DshForgeReviewComment[]> = createSnapshotStore([], { flush: 'sync' });

  getSnapshot = (): readonly DshForgeReviewComment[] => this.store.getSnapshot();
  subscribe = (listener: () => void): (() => void) => this.store.subscribe(listener);

  add(input: Omit<DshForgeReviewComment, 'id' | 'createdAt'>): DshForgeReviewComment {
    const comment: DshForgeReviewComment = {
      ...input,
      id: `forge-comment-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: Date.now(),
    };
    this.store.set([...this.store.getSnapshot(), comment]);
    return comment;
  }
}

export const dshForgeReviewComments = new DshForgeReviewCommentStore();