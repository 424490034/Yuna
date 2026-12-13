// info 下载归因：判断一条下载属于哪个受驱动标签，避免按猜测归属
// info 依据页面上报的标签（精确）、正在等待/运行而武装的标签、标签文档与 frame 地址、以及标签打开链

/** 标签最后一次等待/运行结束后仍保持武装的宽限期：一次调用里点击的下载常稍后才开始 */
export const DOWNLOAD_ARM_GRACE_MS = 30_000;
/** 已关闭标签仍用于把下载链接到其打开者的时长：Chrome 会把变成下载的标签关掉 */
export const CLOSED_TAB_MEMORY_MS = 60_000;
/** 已完成下载归属的保留时长，用于 Chrome 稍后对下载项的变更 */
export const FINISHED_DOWNLOAD_MEMORY_MS = 10 * 60_000;
/** 最多沿打开链回溯的层数：Chrome 的打开链很短，且环必须终止 */
const MAX_OPENER_DEPTH = 16;

/** 下载归属：某个标签、同时命中多个武装标签（故不归属）、或不属于任何标签及原因 */
export type DownloadOwner =
  | { kind: 'tab'; tabKey: string }
  | { kind: 'ambiguous'; tabKeys: string[] }
  | { kind: 'none'; reason: string };

/** 参与归因的标签视图 */
interface TabView {
  url: string;
  opener?: string;
  closedAt?: number;
}

/** 标签的武装状态 */
interface Arming {
  /** 当前持有（relay 连接）导致该标签武装的集合 */
  readonly holders: Set<number>;
  /** 最后一个持有者松开的时间；松开后仍武装一段宽限期 */
  idleSince?: number;
  /** 标签各 frame 的地址（驱动方最近上报） */
  frames: string[];
}

/** 归因所需的下载项最小字段 */
export interface AttributedDownloadItem {
  url: string;
  finalUrl?: string;
  referrer?: string;
}

/** 读取地址的 origin；data:/about: 等不透明地址返回 undefined（否则会匹配任意页面） */
function originOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const origin = new URL(url).origin;
    return origin === 'null' ? undefined : origin;
  } catch {
    return undefined;
  }
}

/** 把下载归因到发起它的受驱动标签，并记住每条下载项的归属 */
export class DownloadAttributor {
  readonly #now: () => number;
  readonly #tabs = new Map<string, TabView>();
  readonly #armed = new Map<string, Arming>();
  readonly #owners = new Map<string, { owner: DownloadOwner; urls: string[]; finishedAt?: number }>();

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  /** 标签地址或打开者变化（或出现） */
  tabChanged(tabKey: string, url: string, opener: string | undefined): void {
    this.#tabs.set(tabKey, opener === undefined ? { url } : { url, opener });
  }

  /** 标签关闭；在保留时长内仍可用于把下载链接到其打开者 */
  tabClosed(tabKey: string): void {
    const view = this.#tabs.get(tabKey);
    if (view) view.closedAt = this.#now();
    this.#armed.delete(tabKey);
  }

  /** holder 武装或解除武装 tabKey；frames 为当前标签 frame 地址 */
  arm(tabKey: string, holder: number, armed: boolean, frames: readonly string[]): void {
    let arming = this.#armed.get(tabKey);
    if (!arming) {
      if (!armed) return;
      arming = { holders: new Set(), frames: [] };
      this.#armed.set(tabKey, arming);
    }
    if (frames.length > 0) arming.frames = [...frames];
    if (armed) {
      arming.holders.add(holder);
      arming.idleSince = undefined;
    } else if (arming.holders.delete(holder) && arming.holders.size === 0) {
      arming.idleSince = this.#now();
    }
  }

  /** holder 消失：不再武装任何标签 */
  release(holder: number): void {
    const now = this.#now();
    for (const arming of this.#armed.values()) {
      if (arming.holders.delete(holder) && arming.holders.size === 0) arming.idleSince = now;
    }
  }

  /** 当前武装的标签：仍被持有，或松开不足宽限期 */
  armedTabs(): string[] {
    const now = this.#now();
    const armed: string[] = [];
    for (const [tabKey, arming] of this.#armed) {
      if (
        arming.holders.size > 0 ||
        (arming.idleSince !== undefined && now - arming.idleSince < DOWNLOAD_ARM_GRACE_MS)
      ) {
        armed.push(tabKey);
      } else {
        this.#armed.delete(tabKey);
      }
    }
    return armed;
  }

  /** itemKey 已记录的归属 */
  owner(itemKey: string): DownloadOwner | undefined {
    return this.#owners.get(itemKey)?.owner;
  }

  /** 为 Chrome 新建的下载项 itemKey 归因并记住；reportedBy 为上报它的标签，driven 判断标签是否受驱动 */
  created(
    itemKey: string,
    item: AttributedDownloadItem,
    reportedBy: string | undefined,
    driven: (tabKey: string) => boolean,
  ): DownloadOwner {
    this.#forgetStale();
    const owner = this.attribute(item, reportedBy, driven);
    this.#owners.set(itemKey, {
      owner,
      urls: [item.url, ...(item.finalUrl ? [item.finalUrl] : [])],
    });
    return owner;
  }

  /** url 的下载是否已归因到 tabKey */
  downloaded(tabKey: string, url: string): boolean {
    for (const { owner, urls } of this.#owners.values()) {
      if (owner.kind === 'tab' && owner.tabKey === tabKey && urls.includes(url)) return true;
    }
    return false;
  }

  /** itemKey 停止进行；其归属再保留一段时间 */
  finished(itemKey: string): void {
    const entry = this.#owners.get(itemKey);
    if (entry && entry.finishedAt === undefined) entry.finishedAt = this.#now();
  }

  /**
   * 判断下载归属：页面上报则归属其标签（或驱动中的打开者）；否则只归属一个
   * 其文档/frame/打开链 origin 与下载 referrer/url 相符的武装受驱动标签。
   */
  attribute(
    item: AttributedDownloadItem,
    reportedBy: string | undefined,
    driven: (tabKey: string) => boolean,
  ): DownloadOwner {
    if (reportedBy !== undefined) {
      for (const tabKey of this.#lineage(reportedBy)) if (driven(tabKey)) return { kind: 'tab', tabKey };
      return { kind: 'none', reason: 'it started in a tab the assistant does not drive' };
    }
    const origins = new Set<string>();
    for (const url of [item.referrer, item.url, item.finalUrl]) {
      const origin = originOf(url);
      if (origin) origins.add(origin);
    }
    const matched = this.armedTabs().filter(
      (tabKey) => driven(tabKey) && this.#relatedOrigins(tabKey).some((origin) => origins.has(origin)),
    );
    if (matched.length === 1) return { kind: 'tab', tabKey: matched[0]! };
    if (matched.length > 1) return { kind: 'ambiguous', tabKeys: matched };
    return { kind: 'none', reason: 'neither its page nor its URL belongs to a tab the assistant drives' };
  }

  /** tabKey，再是其打开者，依此类推 */
  #lineage(tabKey: string): string[] {
    const chain: string[] = [];
    for (let key: string | undefined = tabKey; key !== undefined && chain.length < MAX_OPENER_DEPTH;) {
      if (chain.includes(key)) break;
      chain.push(key);
      key = this.#tabs.get(key)?.opener;
    }
    return chain;
  }

  /** tabKey 文档与 frame、以及它（直接或间接）打开的所有标签的 origin */
  #relatedOrigins(tabKey: string): string[] {
    const urls = [this.#tabs.get(tabKey)?.url ?? '', ...(this.#armed.get(tabKey)?.frames ?? [])];
    for (const [key, view] of this.#tabs) {
      if (key !== tabKey && this.#lineage(key).includes(tabKey)) urls.push(view.url);
    }
    const origins: string[] = [];
    for (const url of urls) {
      const origin = originOf(url);
      if (origin) origins.push(origin);
    }
    return origins;
  }

  /** 清理过期标签与已完成下载归属 */
  #forgetStale(): void {
    const now = this.#now();
    for (const [key, view] of this.#tabs) {
      if (view.closedAt !== undefined && now - view.closedAt > CLOSED_TAB_MEMORY_MS) this.#tabs.delete(key);
    }
    for (const [key, entry] of this.#owners) {
      if (entry.finishedAt !== undefined && now - entry.finishedAt > FINISHED_DOWNLOAD_MEMORY_MS) {
        this.#owners.delete(key);
      }
    }
  }
}
