import { session } from 'electron';
import type { LogicFuncProps } from '../../router';
import { buildBrowserPartition } from './session';

export type YunaBrowserClearReq = {
  /** 调用方窗口身份（URL query yunaWinId），按宿主解析目标分区 */
  yunaWinId?: string;
};

export type YunaBrowserClearResp = {
  ok: boolean;
  error?: string;
};

type Props = LogicFuncProps<YunaBrowserClearReq, YunaBrowserClearResp>;

/** /yuna/browser/clear 入口：清理浏览器会话分区的存储与缓存（分区按宿主隔离） */
export default async function (props: Props): Promise<YunaBrowserClearResp> {
  try {
    const callerWinId =
      typeof props?.requestBody?.body?.yunaWinId === 'string'
        ? props.requestBody.body.yunaWinId
        : '';
    if (!callerWinId) {
      return { ok: false, error: 'invalid-params' };
    }
    const factory = await import('../../../routerWin/ide/yunaAppWindow');
    const hostKey = factory.resolveYunaWindowHostId(callerWinId) ?? callerWinId;
    const ses = session.fromPartition(buildBrowserPartition(hostKey));
    // info 对齐上游清理范围：全部站点存储 + 缓存 + 认证缓存 + DNS 解析缓存 + 存活连接
    await ses.clearStorageData({
      storages: [
        'cachestorage',
        'cookies',
        'filesystem',
        'indexdb',
        'localstorage',
        'shadercache',
        'websql',
        'serviceworkers',
      ],
    });
    await ses.clearCache();
    await ses.clearAuthCache();
    await ses.clearHostResolverCache();
    await ses.closeAllConnections();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: `clear-failed: ${(error as Error).message}` };
  }
}
