// info Tab（分离子窗口）IPC 路由 Schema 定义
// info 与 cherry-studio 的 src/shared/ipc/schemas/tab.ts 对齐
// info 定义子窗口的分离/附加/拖拽结束路由

import * as z from 'zod';

import { defineRoute } from '../define';

// info Tab 数据接口
export interface Tab {
  // info Tab 唯一标识
  id: string;
  // info Tab 类型
  type: 'route' | 'webview';
  // info 当前 URL
  url: string;
  // info 标题
  title: string;
  // info 图标
  icon?: string;
  // info 元数据
  metadata?: Record<string, unknown>;
  // info 最后访问时间
  lastAccessTime?: number;
  // info 是否休眠
  isDormant?: boolean;
  // info 是否置顶
  isPinned?: boolean;
}

// info Tab 请求路由 Schema
export const tabRequestSchemas = {
  // info 附加 Tab 到主窗口
  'tab.attach': defineRoute({
    input: z.custom<Tab>(),
    output: z.void(),
  }),
  // info 分离 Tab 为独立子窗口
  'tab.detach': defineRoute({
    input: z.object({
      id: z.string(),
      url: z.string(),
      title: z.string().optional(),
      icon: z.string().optional(),
      type: z.string().optional(),
      isPinned: z.boolean().optional(),
      metadata: z.record(z.string(), z.unknown()).optional(),
      x: z.number().optional(),
      y: z.number().optional(),
    }),
    output: z.void(),
  }),
  // info Tab 拖拽结束
  'tab.drag_end': defineRoute({
    input: z.void(),
    output: z.void(),
  }),
};

// info Tab 事件 Schema
export type TabEventSchemas = {
  // info Tab 已附加事件
  'tab.attached': Tab;
};