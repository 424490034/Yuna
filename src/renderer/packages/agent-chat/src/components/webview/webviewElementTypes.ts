/**
 * webview 实例的共享类型与资源解析器状态。
 */

/** 资源地址解析器（把原始 URI 转成 iframe 可加载地址） */
export type IdeWebviewResourceResolver = (uri: string) => string;

/** 当前资源解析器（集成阶段可替换） */
let resourceResolver: IdeWebviewResourceResolver | null = null;

/** 安装/清除资源解析器 */
export function installIdeWebviewResourceResolver(resolver: IdeWebviewResourceResolver | null): void {
  resourceResolver = resolver;
}

/** 取当前资源解析器 */
export function getIdeWebviewResourceResolver(): IdeWebviewResourceResolver | null {
  return resourceResolver;
}

/** 复位资源解析器（测试场景） */
export function resetIdeWebviewResourceResolver(): void {
  resourceResolver = null;
}

/** iframe 宿主可用的实例面 */
export interface IdeWebviewHandle {
  /** 实例 id */
  readonly id: string;
  /** iframe 元素 */
  readonly container: HTMLElement;
  /** 挂载到父容器并渲染内容 */
  mountTo(parent: HTMLElement, targetWindow: Window): void;
  /** 从 DOM 摘除（保留内容，供再次挂载） */
  detach(): void;
  /** 销毁实例 */
  dispose(): void;
  /** 设置 HTML */
  setHtml(html: string): void;
  /** 向 iframe 发消息 */
  postMessage(message: unknown, transfer?: readonly ArrayBuffer[]): Promise<boolean>;
}
