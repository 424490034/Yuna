/**
 * @jest-environment node
 */
// info 旧 Trace 下线回归测试
// info 校验渲染 API、设置页 Trace Tab、主进程路由与 handler 均已下线，同时确认 observability 底座保留

import fs from 'node:fs';
import path from 'node:path';

import { NodeIPCServerUrl } from '../router';

// info 仓库根目录
const REPO_ROOT = process.cwd();

/** 判断仓库内相对路径文件是否存在 */
function exists(relativePath: string): boolean {
  return fs.existsSync(path.join(REPO_ROOT, relativePath));
}

/** 读取仓库内相对路径文件内容 */
function read(relativePath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf-8');
}

describe('旧 Trace 下线', () => {
  // info 路由常量中不得残留旧 Trace 地址
  it('不应保留旧 Trace 路由常量', () => {
    const urls = Object.values(NodeIPCServerUrl).filter(
      (value) =>
        typeof value === 'string' &&
        (value.includes('/system/global/update/trace') ||
          value.includes('/system/global/get/trace/data') ||
          value.includes('/system/global/clean/trace/data') ||
          value.includes('/ai/sessions/getTraceId')),
    );

    expect(urls).toEqual([]);
  });

  // info 主进程路由注册中不得残留旧 Trace handler
  it('不应保留旧 Trace 路由注册', () => {
    const routerSource = read('src/main/utils/nodeServer/consts/router.ts');
    const systemGlobalRouterSource = read(
      'src/main/utils/nodeServer/router/SystemGlobal/basics.ts',
    );
    const aiRouterSource = read('src/main/utils/nodeServer/router/ai/basics.ts');

    expect(routerSource).not.toContain('SystemGlobalUpdateTrace');
    expect(routerSource).not.toContain('SystemGlobalGetTraceData');
    expect(routerSource).not.toContain('SystemGlobalCleanTraceData');
    expect(routerSource).not.toContain('AISessionsGetTraceId');
    expect(systemGlobalRouterSource).not.toContain('trace/');
    expect(aiRouterSource).not.toContain('AISessionsGetTraceId');
  });

  // info 旧 Trace 渲染 API、页面组件与主进程 handler 文件均已删除
  it('不应保留旧 Trace 实现文件', () => {
    const removedFiles = [
      'src/renderer/src/apis/systemGlobal/trace.ts',
      'src/renderer/src/apis/aiRuntime/traceSettings.ts',
      'src/renderer/src/components/ai/shared/RightPanel/tabs/TraceTab.tsx',
      'src/renderer/src/features/ai/pages/TraceSettings/hooks/useTraceSettings.ts',
      'src/renderer/src/features/ai/pages/TraceSettings/hooks/useTracePolling.ts',
      'src/renderer/src/features/ai/pages/TraceSettings/components/TraceDebugCard.tsx',
      'src/renderer/src/features/ai/pages/TraceSettings/components/TracePage.tsx',
      'src/renderer/src/features/ai/pages/TraceSettings/components/TracePane.tsx',
      'src/renderer/src/features/ai/pages/TraceSettings/components/TraceTree.tsx',
      'src/renderer/src/features/ai/pages/TraceSettings/components/SpanDetail.tsx',
      'src/renderer/src/features/ai/pages/TraceSettings/components/SpanCodeViewer.tsx',
      'src/renderer/src/features/ai/pages/TraceSettings/types/traceNode.ts',
      'src/renderer/src/features/ai/pages/TraceSettings/utils/traceTreeBuilder.ts',
      'src/main/utils/nodeServer/server/systemGlobalControl/trace/update.ts',
      'src/main/utils/nodeServer/server/systemGlobalControl/trace/getData.ts',
      'src/main/utils/nodeServer/server/systemGlobalControl/trace/cleanLocalData.ts',
    ];

    for (const file of removedFiles) {
      expect(exists(file)).toBe(false);
    }
  });

  // info 渲染侧不得再引用旧 Trace hook，设置页也不得保留 Trace Tab
  it('不应保留旧 Trace 引用', () => {
    const sessionsApiSource = read('src/renderer/src/apis/ai/sessions.ts');
    const settingsPageSource = read(
      'src/renderer/src/features/ai/pages/TraceSettings/index.tsx',
    );

    expect(sessionsApiSource).not.toContain('useGetSessionTraceId');
    expect(settingsPageSource).not.toContain('链路追踪');
    expect(settingsPageSource).not.toContain('TraceDebugCard');
  });

  // info observability 共享底座与保留页签不随旧 Trace 下线
  it('应保留 observability 底座与其余设置页签', () => {
    const retainedFiles = [
      'src/main/utils/aiRuntime/observability/index.ts',
      'src/main/utils/aiRuntime/observability/runtime/NodeTraceService.ts',
      'src/main/utils/aiRuntime/observability/storage/TraceStorageService.ts',
      'src/renderer/src/features/ai/pages/TraceSettings/components/AIKK/AIKKSettings.tsx',
      'src/renderer/src/features/ai/pages/TraceSettings/components/WebSearchSettings.tsx',
      'src/renderer/src/features/ai/pages/TraceSettings/components/FileProcessingTabContent.tsx',
    ];

    for (const file of retainedFiles) {
      expect(exists(file)).toBe(true);
    }
  });
});
