/**
 * 扩展宿主编辑器服务桥：把 IDE 侧编辑器实例与官方 editorService 打通。
 *
 * 官方语义锚点（1.138.0）：
 * - mainThreadDocumentsAndEditors `_updateState` 从 ICodeEditorService.listCodeEditors()
 *   + IEditorService.activeTextEditorControl 计算 activeEditor（L230-262）；
 * - $tryShowTextDocument（mainThreadEditors L244-274）经 editorService.openEditor 打开并定位；
 * - 37.3.3 集成层 wrapOpenEditor 先在 ICodeEditorService.listCodeEditors() 找已展示该模型的
 *   StandaloneEditor（IDE 实例天然在其中），找不到才调 openEditor fallback——本模块即实现该 fallback：
 *   把「模型已解析但无编辑器展示」的资源路由到 IDE 既有 tab 打开链路。
 */

import type { editor as MonacoEditorNS } from 'monaco-editor';
import type { ICodeEditor } from '@codingame/monaco-vscode-api/vscode/vs/editor/browser/editorBrowser';
import type {
  IEditorOptions,
  IReference,
} from '@codingame/monaco-vscode-editor-service-override';
import type { IResolvedTextEditorModel } from '@codingame/monaco-vscode-model-service-override/vscode/vs/editor/common/services/resolverService';

/** IDE 打开器依赖（由 AppMainWorkspace 装配时注入，避免本模块耦合 React 状态） */
export interface IdeEditorOpenerDeps {
  /** 把资源打开/激活到某个编辑器组 tab（复用 IDE 既有打开链路）；打开失败返回 null */
  openResourceInIde(resourceUri: string): Promise<MonacoEditorNS.IStandaloneCodeEditor | null>;
}

/** 装配的打开器依赖（模块级单例；未装配时 fallback 返回 undefined 走官方回落） */
let openerDeps: IdeEditorOpenerDeps | null = null;

/** 是否已装配 IDE 打开器依赖（供运行态探针与测试判定） */
export function isIdeEditorOpenerInstalled(): boolean {
  return openerDeps !== null;
}

/** 装配 IDE 打开器依赖（幂等覆盖；AppMainWorkspace 等宿主装配点调用） */
export function installIdeEditorOpener(deps: IdeEditorOpenerDeps): void {
  openerDeps = deps;
}

/** 解除装配（测试与工作区卸载场景） */
export function resetIdeEditorOpener(): void {
  openerDeps = null;
}

/** 经 IDE 打开链路打开资源（调试钩子与运行态探针使用；未装配返回 false） */
export async function openIdeResource(resourceUri: string): Promise<boolean> {
  if (!openerDeps) {
    return false;
  }
  try {
    await openerDeps.openResourceInIde(resourceUri);
    return true;
  } catch {
    return false;
  }
}

/**
 * 官方编辑器集合动态探测：从官方 ICodeEditorService 取当前全部编辑器实例。
 *
 * 官方语义（mainThreadDocumentsAndEditors `_updateState`）：扩展可见的编辑器集合
 * 即 ICodeEditorService.listCodeEditors()（过滤 simple widget 与过大模型）。
 * IDE 的 monaco 实例与官方服务同口径创建，天然出现在该集合——实例可见性由官方机制承担，
 * 本函数是活动编辑器投影与运行态探针的取数口。
 */
export async function listOfficialCodeEditors(): Promise<MonacoEditorNS.IStandaloneCodeEditor[]> {
  try {
    const { StandaloneServices } = await import('@codingame/monaco-vscode-api');
    const { ICodeEditorService } = await import(
      '@codingame/monaco-vscode-api/vscode/vs/editor/browser/services/codeEditorService.service'
    );
    const service = StandaloneServices.get(ICodeEditorService) as unknown as {
      listCodeEditors(): Array<MonacoEditorNS.IStandaloneCodeEditor & { isSimpleWidget?: boolean }>;
    };
    return service
      .listCodeEditors()
      .filter((editor) => editor.isSimpleWidget !== true);
  } catch {
    return [];
  }
}

/**
 * 活动编辑器实例探测：官方 activeTextEditorControl 语义（焦点编辑器优先）。
 * 返回当前焦点组正在展示的编辑器实例（无焦点编辑器时 null）。
 */
export async function getFocusedOfficialCodeEditor(): Promise<MonacoEditorNS.IStandaloneCodeEditor | null> {
  try {
    const { StandaloneServices } = await import('@codingame/monaco-vscode-api');
    const { ICodeEditorService } = await import(
      '@codingame/monaco-vscode-api/vscode/vs/editor/browser/services/codeEditorService.service'
    );
    const service = StandaloneServices.get(ICodeEditorService) as unknown as {
      getFocusedCodeEditor(): MonacoEditorNS.IStandaloneCodeEditor | null;
    };
    return service.getFocusedCodeEditor();
  } catch {
    return null;
  }
}

/**
 * editorService fallback：官方 wrapOpenEditor 在本仓编辑器集合找不到目标模型时调用。
 * 把「模型已解析」的资源路由到 IDE 打开链路并取回编辑器实例（IDE 侧已展示该模型）。
 * 打开失败/未装配 → undefined（官方回落逻辑接管）。
 */
export async function resolveIdeCodeEditor(
  modelRef: IReference<IResolvedTextEditorModel>,
  _options: IEditorOptions | undefined,
  _sideBySide: boolean | undefined
): Promise<ICodeEditor | undefined> {
  const resourceUri = modelRef.object.textEditorModel.uri.toString();
  modelRef.dispose();
  if (!openerDeps) {
    return undefined;
  }
  try {
    const editor = await openerDeps.openResourceInIde(resourceUri);
    return (editor as ICodeEditor | null) ?? undefined;
  } catch {
    return undefined;
  }
}
