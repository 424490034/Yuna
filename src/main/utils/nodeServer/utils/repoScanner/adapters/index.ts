/**
 * 适配器注册表
 * 按优先级排序的硬编码数组，first-match-wins策略
 */
import type { RepoAdapter, ScannedAgentFile } from '../types';
import { frontmatterAdapter } from './frontmatterAdapter';
import { crewaiYamlAdapter } from './crewaiYamlAdapter';
import { categoryDirAdapter } from './categoryDirAdapter';
import { flatFileAdapter } from './flatFileAdapter';
import { genericAdapter } from './genericAdapter';

/* 适配器列表（按优先级排序，数值越小优先级越高） */
const adapters: RepoAdapter[] = [
  frontmatterAdapter,
  crewaiYamlAdapter,
  categoryDirAdapter,
  flatFileAdapter,
  genericAdapter,
];

/**
 * 自动检测并返回匹配的适配器
 * 按优先级从高到低遍历，第一个detect返回true的适配器即被选中
 */
export function detectAdapter(files: ScannedAgentFile[]): RepoAdapter {
  for (const adapter of adapters) {
    if (adapter.detect(files)) {
      return adapter;
    }
  }
  /* 兜底：genericAdapter的detect始终返回true，理论上不会走到这里 */
  return genericAdapter;
}

/**
 * 获取所有适配器（用于调试/展示）
 */
export function getAdapters(): RepoAdapter[] {
  return [...adapters];
}
