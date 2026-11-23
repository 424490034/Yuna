/**
 * @jest-environment node
 */

import fs from 'node:fs';
import path from 'node:path';
import { NodeIPCServerUrl } from '../../../consts/router';

/** 仓库根目录 */
const REPO_ROOT = process.cwd();

/** 读取仓库内文件 */
const read = (relativePath: string): string =>
  fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');

/** 判断仓库内文件是否存在 */
const exists = (relativePath: string): boolean =>
  fs.existsSync(path.join(REPO_ROOT, relativePath));

/** 已删除的路由地址 */
const REMOVED_ROUTES = [
  '/aria2/app/init',
  '/aria2/app/quit',
  '/aria2/config/global/options',
  '/aria2/session/save',
  '/aria2/engine/shutdown',
  '/aria2/multicall',
  '/aria2/engine/start',
  '/aria2/engine/stop',
  '/aria2/activity/clear',
  '/aria2/nat/enable',
  '/aria2/nat/disable',
  '/aria2/task/uris',
  '/aria2/task/servers',
  '/aria2/task/position/change',
  '/aria2/task/uri/change',
  '/aria2/task/add/metalink',
  '/aria2/task/force/remove',
  '/aria2/task/force/pause/all',
  '/aria2/tracker/sources',
  '/aria2/tracker/sources/save',
  '/aria2/tracker/effective',
  '/download-bridge/download/submit',
];

/** 已删除的路由枚举名 */
const REMOVED_ROUTE_NAMES = [
  'Aria2InitApp',
  'Aria2QuitApp',
  'Aria2GetGlobalOptions',
  'Aria2SaveSession',
  'Aria2ShutdownEngine',
  'Aria2Multicall',
  'Aria2StartEngine',
  'Aria2StopEngine',
  'Aria2ClearActivity',
  'Aria2EnableNat',
  'Aria2DisableNat',
  'Aria2GetTaskUris',
  'Aria2GetTaskServers',
  'Aria2ChangeTaskPosition',
  'Aria2ChangeTaskUri',
  'Aria2AddMetalinkTask',
  'Aria2ForceRemoveTask',
  'Aria2ForcePauseAllTask',
  'Aria2GetTrackerSources',
  'Aria2SaveTrackerSources',
  'Aria2GetEffectiveTrackers',
  'DownloadBridgeDownloadSubmit',
];

/** 已删除的渲染层 hook */
const REMOVED_HOOKS = [
  'useInitAria2App',
  'useQuitAria2App',
  'useGetGlobalOptions',
  'useSaveSession',
  'useShutdownEngine',
  'useMulticall',
  'useStartEngine',
  'useStopEngine',
  'useClearActivity',
  'useEnableNat',
  'useDisableNat',
  'useGetTaskUris',
  'useGetTaskServers',
  'useChangeTaskPosition',
  'useChangeTaskUri',
  'useAddMetalinkTask',
  'useForceRemoveTask',
  'useForcePauseAllTask',
  'useGetTrackerSources',
  'useSaveTrackerSources',
  'useGetEffectiveTrackers',
];

/** 已删除的实现文件 */
const REMOVED_FILES = [
  'src/main/utils/nodeServer/server/aria2/app/initAria2App.ts',
  'src/main/utils/nodeServer/server/aria2/app/quitAria2App.ts',
  'src/main/utils/nodeServer/server/aria2/config/getGlobalOptions.ts',
  'src/main/utils/nodeServer/server/aria2/config/saveSession.ts',
  'src/main/utils/nodeServer/server/aria2/config/shutdownEngine.ts',
  'src/main/utils/nodeServer/server/aria2/config/multicall.ts',
  'src/main/utils/nodeServer/server/aria2/config/startEngine.ts',
  'src/main/utils/nodeServer/server/aria2/config/stopEngine.ts',
  'src/main/utils/nodeServer/server/aria2/activity/clear.ts',
  'src/main/utils/nodeServer/server/aria2/nat/enable.ts',
  'src/main/utils/nodeServer/server/aria2/nat/disable.ts',
  'src/main/utils/nodeServer/server/aria2/query/getTaskUris.ts',
  'src/main/utils/nodeServer/server/aria2/query/getTaskServers.ts',
  'src/main/utils/nodeServer/server/aria2/query/changeTaskPosition.ts',
  'src/main/utils/nodeServer/server/aria2/query/changeTaskUri.ts',
  'src/main/utils/nodeServer/server/aria2/task/addMetalinkTask.ts',
  'src/main/utils/nodeServer/server/aria2/task/forceRemoveTask.ts',
  'src/main/utils/nodeServer/server/aria2/task/forcePauseAllTask.ts',
  'src/main/utils/nodeServer/server/aria2/tracker/getSources.ts',
  'src/main/utils/nodeServer/server/aria2/tracker/saveSources.ts',
  'src/main/utils/nodeServer/server/aria2/tracker/getEffective.ts',
];

describe('DC-MIG-063 孤儿接口清理', () => {
  it('已删除的路由不再出现在枚举值中', () => {
    const routeValues = new Set<unknown>(Object.values(NodeIPCServerUrl));
    for (const route of REMOVED_ROUTES) {
      expect(routeValues.has(route)).toBe(false);
    }
  });

  it('路由枚举与注册不再引用已删除接口', () => {
    const enumSource = read('src/main/utils/nodeServer/consts/router.ts');
    const routerSource = read(
      'src/main/utils/nodeServer/router/aria2/index.ts',
    );
    for (const name of REMOVED_ROUTE_NAMES) {
      expect(enumSource).not.toContain(name);
      expect(routerSource).not.toContain(name);
    }
  });

  it('渲染层不再导出孤儿 hook', () => {
    const hookSources = [
      'src/renderer/src/apis/aria2/app.ts',
      'src/renderer/src/apis/aria2/config.ts',
      'src/renderer/src/apis/aria2/downloader.ts',
      'src/renderer/src/apis/aria2/nat.ts',
      'src/renderer/src/apis/aria2/query.ts',
      'src/renderer/src/apis/aria2/task.ts',
      'src/renderer/src/apis/aria2/tracker.ts',
    ]
      .map(read)
      .join('\n');
    for (const hook of REMOVED_HOOKS) {
      expect(hookSources).not.toContain(hook);
    }
  });

  it('孤儿实现文件已移除', () => {
    for (const file of REMOVED_FILES) {
      expect(exists(file)).toBe(false);
    }
  });

  it('forcePause 已接入行操作且保留路由', () => {
    expect(Object.values(NodeIPCServerUrl)).toContain('/aria2/task/force/pause');
    expect(
      read(
        'src/renderer/src/features/downloadFiles/pages/Downloads/components/DownloadRow.tsx',
      ),
    ).toContain("'force-pause'");
    expect(
      read(
        'src/renderer/src/features/downloadFiles/pages/Downloads/hooks/useDownloadsRowActions.ts',
      ),
    ).toContain('forcePauseTask(task.id)');
  });

  it('下载桥接扩展协议提交仍保留', () => {
    expect(Object.values(NodeIPCServerUrl)).not.toContain(
      '/download-bridge/download/submit',
    );
    expect(
      read('src/main/utils/downloadBridge/bridgeHttp.ts'),
    ).toContain("'/download/submit'");
    expect(
      read('resources/download-extension/shared/bridge-api.js'),
    ).toContain('submitDownload');
  });
});
