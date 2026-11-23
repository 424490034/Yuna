// info 子代理 sidecar 产物配对核心：<artifactsDir>/<agentId>.md + .json（同目录配对）（P3.2）
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

// info 路径清洗（与子代理 transcript 同规则）
import { sanitizeTranscriptFilePart } from '../chat/subAgentTranscriptCore';

// info sidecar 成对路径（md + json）
export interface SidecarPaths {
  // info markdown 产物路径
  md: string;
  // info 结构化 JSON 产物路径
  json: string;
}

// info sidecar 写入内容（json 缺省表示本轮无结构化数据）
export interface SidecarContent {
  // info markdown 正文
  md: string;
  // info 结构化数据
  json?: unknown;
}

// info sidecar 成对路径推导
export function sidecarPaths(artifactsDir: string, agentId: string): SidecarPaths {
  const base = path.join(artifactsDir, sanitizeTranscriptFilePart(agentId));
  return { md: `${base}.md`, json: `${base}.json` };
}

// info 清理陈旧 sidecar json（本轮无结构化数据时；缺失静默）
export async function cleanStaleSidecar(artifactsDir: string, agentId: string): Promise<void> {
  const paths = sidecarPaths(artifactsDir, agentId);
  await fs.rm(paths.json, { force: true });
}

// info sidecar 读取结果（跨实例读取已发布产物）
export interface SidecarSnapshot {
  // info 成对文件路径
  paths: SidecarPaths;
  // info markdown 正文
  md: string;
  // info 结构化 JSON（缺失表示本轮无结构化产物）
  json?: unknown;
}

// info 读 sidecar（md 缺失返回 undefined；json 缺失或损坏时仅返回 md）
export async function readSidecar(artifactsDir: string, agentId: string): Promise<SidecarSnapshot | undefined> {
  const paths = sidecarPaths(artifactsDir, agentId);
  let md: string;
  try {
    md = await fs.readFile(paths.md, 'utf-8');
  } catch {
    // info 产物尚未发布
    return undefined;
  }
  try {
    const json = JSON.parse(await fs.readFile(paths.json, 'utf-8')) as unknown;
    return { paths, md, json };
  } catch {
    // info 无结构化产物或半写损坏：只回正文
    return { paths, md };
  }
}

// info 写 sidecar（md 必写；json 缺省清理陈旧 json；目录懒创建）
export async function writeSidecar(
  artifactsDir: string,
  agentId: string,
  content: SidecarContent,
): Promise<SidecarPaths & { wroteJson: boolean }> {
  const paths = sidecarPaths(artifactsDir, agentId);
  await fs.mkdir(artifactsDir, { recursive: true });
  await fs.writeFile(paths.md, content.md, 'utf-8');
  if (content.json === undefined) {
    await cleanStaleSidecar(artifactsDir, agentId);
    return { ...paths, wroteJson: false };
  }
  await fs.writeFile(paths.json, JSON.stringify(content.json, null, 2), 'utf-8');
  return { ...paths, wroteJson: true };
}
