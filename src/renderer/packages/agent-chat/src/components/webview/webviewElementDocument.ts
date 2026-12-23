/**
 * webview 文档渲染：按内容选项更新 sandbox 并写入 srcdoc，返回是否缺少扩展 CSP 声明。
 */

import type { WebviewContentOptions } from '@codingame/monaco-vscode-api/vscode/vs/workbench/contrib/webview/browser/webview';
import { buildWebviewDocument, buildWebviewSandbox } from './webviewDocument';
import { parseWebviewState } from './webviewMessaging';
import { resolveWebviewResourceUrl } from '../../utils/webviewRegistry';
import type { IdeWebviewResourceResolver } from './webviewElementTypes';

/** 文档渲染入参 */
export interface WebviewDocumentRenderInput {
  /** 目标 iframe */
  iframe: HTMLIFrameElement;
  /** 原始 HTML */
  html: string;
  /** 文档标题 */
  title?: string;
  /** 内容选项 */
  contentOptions: WebviewContentOptions;
  /** 持久化状态（JSON 串） */
  stateValue?: string;
  /** 父窗口来源 */
  parentOrigin: string;
  /** 资源解析器 */
  resourceResolver?: IdeWebviewResourceResolver | null;
}

/** 文档是否已声明 CSP */
export function hasDeclaredCsp(html: string): boolean {
  return /<meta[^>]+content-security-policy/i.test(html);
}

/** 渲染文档并返回扩展是否声明了 CSP */
export function renderWebviewDocument(input: WebviewDocumentRenderInput): boolean {
  const allowScripts = input.contentOptions.allowScripts === true;
  const allowForms = (input.contentOptions.allowForms ?? allowScripts) === true;
  input.iframe.setAttribute('sandbox', buildWebviewSandbox({ allowScripts, allowForms }));
  input.iframe.srcdoc = buildWebviewDocument({
    html: input.html,
    title: input.title,
    allowScripts,
    allowForms,
    state: parseWebviewState(input.stateValue),
    parentOrigin: input.parentOrigin,
    allowMultipleAcquire: input.contentOptions.allowMultipleAPIAcquire,
    resolveResourceUrl: (url) => resolveWebviewResourceUrl(url, input.resourceResolver ?? undefined),
  });
  return hasDeclaredCsp(input.html);
}
