// info Skills 市场 yuna 通道封装
import { installPlatformYunaShell } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import { normalizeClawhub, readResults } from './marketSkill';
import type { ClawhubResult } from './marketSkill';
import type { MarketSkill } from '../../../../../apis/aiRuntime/skillManager';

// info yuna 平台壳类型
export type YunaShell = NonNullable<Window['yunaShell']>;

// info 市场安装通道结果
export interface MarketInstallResponse {
  ok?: boolean;
  error?: string;
}

// info 搜索归一结果
export interface SearchOutcome {
  // info 后端聚合源结果
  multiSkills: MarketSkill[];
  // info clawhub 源归一结果
  clawhubSkills: MarketSkill[];
  // info 双源是否均失败
  allFailed: boolean;
  // info yuna 通道是否不可用（需要回退旧路由）
  unavailable: boolean;
}

// info 解析 yuna 平台壳（缺失时安装平台桥）
export const resolveMarketShell = (): YunaShell | undefined => {
  if (typeof window === 'undefined') {
    return undefined;
  }
  if (!window.yunaShell) {
    installPlatformYunaShell();
  }
  return window.yunaShell;
};

// info 通过 yuna 通道执行双源搜索
export const searchByYunaShell = async (
  shell: YunaShell,
  keyword: string,
): Promise<SearchOutcome> => {
  const [multiRes, clawhubRes] = await Promise.allSettled([
    shell.invoke('skills:marketSearch', { query: keyword }),
    shell.invoke('skills:clawhubSearch', { query: keyword }),
  ]);
  // info 双通道均返回 null 视为通道未接线，回退旧路由
  const multiUnavailable = multiRes.status === 'fulfilled' && multiRes.value == null;
  const clawhubUnavailable = clawhubRes.status === 'fulfilled' && clawhubRes.value == null;
  if (multiUnavailable && clawhubUnavailable) {
    return { multiSkills: [], clawhubSkills: [], allFailed: false, unavailable: true };
  }
  return {
    multiSkills:
      multiRes.status === 'fulfilled'
        ? readResults<MarketSkill>(multiRes.value)
        : [],
    clawhubSkills:
      clawhubRes.status === 'fulfilled'
        ? normalizeClawhub(readResults<ClawhubResult>(clawhubRes.value))
        : [],
    allFailed: multiRes.status === 'rejected' && clawhubRes.status === 'rejected',
    unavailable: false,
  };
};
