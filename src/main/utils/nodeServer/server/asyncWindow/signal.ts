import { LogicFuncProps } from '../../router';

/** async 子窗口信号类型 */
export type YunaWindowSignalType = 'browserReady';

export type YunaWindowSignalReq = {
  /** 信号类型 */
  type?: YunaWindowSignalType;
  /** 调用方窗口身份（URL query yunaWinId） */
  yunaWinId?: string;
};

export type YunaWindowSignalResp = {
  ok: boolean;
  error?: string;
};

type Props = LogicFuncProps<YunaWindowSignalReq, YunaWindowSignalResp>;

/** async 子窗口信号上报入口（独立浏览器窗口就绪握手等） */
export default async function (props: Props): Promise<YunaWindowSignalResp> {
  const body = props?.requestBody?.body ?? {};
  const type = body.type;
  const callerWinId = typeof body.yunaWinId === 'string' ? body.yunaWinId : '';
  if (type !== 'browserReady' || !callerWinId) {
    return { ok: false, error: 'invalid-params' };
  }
  // info 就绪信号仅作确认回执，无主进程副作用
  return { ok: true };
}
