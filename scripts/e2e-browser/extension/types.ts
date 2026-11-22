// info 扩展 E2E 共享类型：浏览器种类、会话能力、场景上下文与结果
import type { AppBridgeClient } from './appBridgeClient';
import type { DownloadFixture } from './downloadFixture';
import type { TabSnapshot } from './tabLifecycle';

// info 参与测试的浏览器（Edge 复用 Chromium 扩展与协议）
export type BrowserKind = 'chromium' | 'edge' | 'firefox';

// info 扩展暂存形态（只区分 Chromium 系与 Firefox）
export type ExtensionFlavor = 'chromium' | 'firefox';

// info 单条场景状态
export type ScenarioStatus = 'PASS' | 'FAIL' | 'SKIP';

// info 场景执行结果
export interface ScenarioResult {
  // info 场景标识
  id: string;
  // info 浏览器种类
  browser: BrowserKind;
  // info 展示名称
  name: string;
  // info 执行状态
  status: ScenarioStatus;
  // info 耗时毫秒
  durationMs: number;
  // info 失败原因
  failures: string[];
  // info 证据文本
  evidence: string[];
}

// info 统一扩展会话能力：Chromium 与 Firefox 各自实现
export interface ExtensionSession {
  // info 浏览器种类
  browser: BrowserKind;
  // info 扩展运行标识（Chromium 为解包 ID，Firefox 为附加组件 ID）
  extensionId: string;
  // info 打开扩展弹窗页面
  openPopup(): Promise<void>;
  // info 按标签文本填写输入框
  fillLabel(label: string, value: string): Promise<void>;
  // info 按文本点击元素
  clickText(text: string, selector?: string): Promise<void>;
  // info 向扩展后台发送消息
  sendMessage<T = unknown>(message: unknown): Promise<T>;
  // info 读取扩展本地存储
  readStorage(): Promise<Record<string, unknown>>;
  // info 写入扩展本地存储
  writeStorage(patch: Record<string, unknown>): Promise<void>;
  // info 读取徽标文本
  readBadge(): Promise<string>;
  // info 触发一次浏览器下载
  triggerDownload(url: string): Promise<void>;
  // info 读取弹窗正文
  readBodyText(): Promise<string>;
  // info 打开新标签页并等待加载
  openTab?(url: string): Promise<void>;
  // info 读取当前标签页快照
  readActiveTab?(): Promise<TabSnapshot>;
  // info 关闭当前标签页
  closeActiveTab?(): Promise<void>;
  // info 关闭浏览器会话
  close(): Promise<void>;
}

// info 浏览器启动器：按 profile 目录拉起会话
export interface BrowserLauncher {
  // info 浏览器种类
  browser: BrowserKind;
  // info 启动并返回可用会话
  launch(profileDir: string): Promise<ExtensionSession>;
}

// info 场景执行依赖
export interface ScenarioDeps {
  // info 应用桥客户端
  client: AppBridgeClient;
  // info 下载 fixture
  fixture: DownloadFixture;
  // info 当前浏览器启动器
  launcher: BrowserLauncher;
  // info 当前浏览器种类
  browser: BrowserKind;
  // info aria2 临时下载目录
  downloadDir: string;
  // info fixture 基础地址
  fixtureBaseUrl: string;
  // info 是否无头运行
  headless: boolean;
  // info profile 根目录
  profileRoot: string;
  // info 运行日志
  log: (message: string) => void;
  // info 已启动会话的扩展标识（供原生主机功能腿使用）
  extensionIds: Partial<Record<BrowserKind, string>>;
}

// info 场景定义
export interface ScenarioDefinition {
  // info 场景标识
  id: string;
  // info 展示名称
  name: string;
  // info 执行函数，返回证据文本
  run: (deps: ScenarioDeps) => Promise<string[]>;
}
