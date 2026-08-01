// info Webview IPC 路由 Schema 定义
// info 与 cherry-studio 的 src/shared/ipc/schemas/webview.ts 对齐
// info 定义 MiniApp <webview> 宿主端控制的路由

import type { WebviewKeyEvent } from '../../types/webview';
import * as z from 'zod';

import { defineRoute } from '../define';

// info Webview 请求路由 Schema
export const webviewRequestSchemas = {
  // info 设置 webview 是否在外部浏览器打开链接
  'webview.set_open_link_external': defineRoute({
    input: z.object({ webviewId: z.number(), isExternal: z.boolean() }),
    output: z.void(),
  }),
  // info 设置 webview 是否启用拼写检查
  'webview.set_spell_check_enabled': defineRoute({
    input: z.object({ webviewId: z.number(), isEnable: z.boolean() }),
    output: z.void(),
  }),
  // info 将 webview 内容打印为 PDF
  'webview.print_to_pdf': defineRoute({
    input: z.object({ webviewId: z.number() }),
    output: z.string().nullable(),
  }),
  // info 将 webview 内容保存为 HTML
  'webview.save_as_html': defineRoute({
    input: z.object({ webviewId: z.number() }),
    output: z.string().nullable(),
  }),
};

// info Webview 事件 Schema
export type WebviewEventSchemas = {
  // info 搜索热键按下事件（宿主 → 渲染进程）
  'webview.search_hotkey_pressed': WebviewKeyEvent;
};