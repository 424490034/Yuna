import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type {
  AppliedProxySnapshot,
  ProxySettings,
  SystemProxySource,
} from '../../../../aria2/proxy';

/** 导入系统代理响应 */
export interface ImportSystemProxyResponse {
  /** 是否成功 */
  ok: boolean;
  /** 可读原因 */
  reason: string;
  /** 导入后的设置 */
  settings: ProxySettings;
  /** 已应用快照 */
  snapshot: AppliedProxySnapshot | null;
  /** 系统代理解析来源 */
  source: SystemProxySource;
  /** 是否已回退直连 */
  fallback: boolean;
}

type ImportSystemProxyProps = LogicFuncProps<
  Record<string, never>,
  ImportSystemProxyResponse
>;

/**
 * 导入系统代理
 * @returns 导入结果
 */
export default async function importSystemProxy(
  _props: ImportSystemProxyProps,
): Promise<ImportSystemProxyResponse> {
  return Aria2Application.importSystemProxyFromOS();
}
