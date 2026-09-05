import type { LogicFuncProps } from '../../router';

export type AsyncBrowserCaptureReq = {
  /** 抓包动作（start/stop/clear/getState/listRequests/syncState 等） */
  action?: string;
  /** 调用方窗口身份（URL query asyncWinId），用于解析宿主维度 */
  asyncWinId?: string;
  [key: string]: unknown;
};

export type AsyncBrowserCaptureResp = Record<string, unknown>;

type Props = LogicFuncProps<AsyncBrowserCaptureReq, AsyncBrowserCaptureResp>;

/** /async/browser/capture 入口：抓包核心动作分发 */
export default async function (props: Props): Promise<AsyncBrowserCaptureResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';
  const callerWinId = typeof body.asyncWinId === 'string' ? body.asyncWinId : '';
  if (!action || !callerWinId) {
    return { ok: false, error: 'invalid-params' };
  }
  // info 延迟加载抓包服务与窗口工厂，规避与 main.ts 的静态循环依赖
  const [{ handleCaptureAction }, factory] = await Promise.all([
    import('./captureService'),
    import('../../../routerWin/ide/asyncAppWindow'),
  ]);
  const hostKey = factory.resolveAsyncWindowHostId(callerWinId) ?? callerWinId;
  return (await handleCaptureAction(hostKey, action, body)) as AsyncBrowserCaptureResp;
}
