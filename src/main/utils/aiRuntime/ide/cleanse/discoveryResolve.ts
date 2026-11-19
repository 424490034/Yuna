/**
 * 检查器发现解析：按注入源优先级产出检出清单与缺失清单
 * 缺省走真实双通道探测；注入源仅覆盖其中一部分时缺失清单为空。
 */
import { discoverCleanseCatalog } from './checkersCore';
import type { CleanseDiscoveryResult, DiscoveredChecker } from './cleanseTypes';

/** 发现来源（服务注入式；单测替换 fake） */
export interface CleanseDiscoverySources {
  /** 完整发现结果（检出 + 缺失） */
  discoverSuite?: (projectCwd: string) => Promise<CleanseDiscoveryResult>;
  /** 仅检出清单（兼容旧注入口径） */
  discoverCheckers?: (projectCwd: string) => Promise<DiscoveredChecker[]>;
}

/**
 * 解析本次运行的检查器发现结果
 *
 * @param projectCwd 项目根目录
 * @param sources 注入的发现来源
 * @returns 检出清单与缺失清单
 */
export async function resolveCleanseDiscovery(
  projectCwd: string,
  sources: CleanseDiscoverySources,
): Promise<CleanseDiscoveryResult> {
  if (sources.discoverSuite) {
    return sources.discoverSuite(projectCwd);
  }
  if (sources.discoverCheckers) {
    return { checkers: await sources.discoverCheckers(projectCwd), skipped: [] };
  }
  return discoverCleanseCatalog(projectCwd);
}
