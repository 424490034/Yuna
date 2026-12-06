/**
 * workflowRuntime — 工作流 setup 步骤的运行时解析（有 IO）。
 *
 * 解析顺序：环境变量覆盖 > 用户已装 Node > mise 托管 Node（见 workflowRuntimeCore）。
 * 探测只读文件系统与进程环境，不执行任何命令。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { getMiseNodeExecutablePath } from '../../../../binary/binaryEnv';
import {
  describeWorkflowRuntime,
  resolveWorkflowRuntime,
  type WorkflowRuntimeProbeInput,
  type WorkflowRuntimeResolution,
} from './workflowRuntimeCore';

/** 覆盖运行时的环境变量名 */
export const WORKFLOW_NODE_ENV = 'YUNA_WORKFLOW_NODE';

/**
 * 判断路径是否为可执行文件
 *
 * @param candidate 候选路径
 * @returns 是否存在且为文件
 */
function isExecutableFile(candidate: string | null): string | null {
  if (!candidate) {
    return null;
  }
  try {
    return fs.existsSync(candidate) && fs.statSync(candidate).isFile() ? candidate : null;
  } catch {
    return null;
  }
}

/**
 * 探测用户已安装的 Node（PATH 常见安装位置）
 *
 * @returns 可执行路径；未找到为 null
 */
function probeUserNode(): string | null {
  const binary = process.platform === 'win32' ? 'node.exe' : 'node';
  const candidates: string[] = [];
  // info 优先取当前进程使用的 Node（工作流 CLI 与 IDE 同栈最稳）
  if (process.execPath && path.basename(process.execPath).toLowerCase() === binary.toLowerCase()) {
    candidates.push(process.execPath);
  }
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    const trimmed = dir.trim();
    if (trimmed) {
      candidates.push(path.join(trimmed, binary));
    }
  }
  // info 常见安装位置兜底（PATH 未覆盖的场景）
  if (process.platform === 'win32') {
    candidates.push(path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'nodejs', binary));
  } else {
    candidates.push(path.join(os.homedir(), '.nvm', 'current', 'bin', binary));
    candidates.push('/usr/local/bin/node', '/usr/bin/node');
  }
  for (const candidate of candidates) {
    const hit = isExecutableFile(candidate);
    if (hit) {
      return hit;
    }
  }
  return null;
}

/**
 * 探测 mise 托管 Node
 *
 * @returns 可执行路径；未就绪为 null
 */
function probeMiseNode(): string | null {
  try {
    return isExecutableFile(getMiseNodeExecutablePath());
  } catch {
    return null;
  }
}

/**
 * 解析工作流运行时 Node
 *
 * @param overrides 探测结果覆盖（测试或显式指定用）
 * @returns 解析结果
 */
export function resolveWorkflowRuntimeNode(
  overrides: Partial<WorkflowRuntimeProbeInput> = {},
): WorkflowRuntimeResolution {
  const input: WorkflowRuntimeProbeInput = {
    envNode: overrides.envNode ?? process.env[WORKFLOW_NODE_ENV] ?? null,
    userNode: overrides.userNode ?? probeUserNode(),
    miseNode: overrides.miseNode ?? probeMiseNode(),
  };
  return resolveWorkflowRuntime(input);
}

/**
 * 渲染运行时说明（诊断面板用）
 *
 * @param overrides 探测结果覆盖
 * @returns 可读说明
 */
export function describeWorkflowRuntimeNode(
  overrides: Partial<WorkflowRuntimeProbeInput> = {},
): string {
  return describeWorkflowRuntime(resolveWorkflowRuntimeNode(overrides));
}

/**
 * 为子进程构造注入 Node 所在目录的 PATH
 *
 * setup 步骤命令（npm / npx / 工作流 CLI）依赖 Node 在 PATH 前部可解析。
 *
 * @param resolution 运行时解析结果
 * @param baseEnv 基础环境变量（缺省取 process.env）
 * @returns 注入后的环境变量
 */
export function buildWorkflowRuntimeEnv(
  resolution: WorkflowRuntimeResolution,
  baseEnv: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  if (!resolution.executable) {
    return { ...baseEnv };
  }
  const nodeDir = path.dirname(resolution.executable);
  const currentPath = baseEnv.PATH ?? baseEnv.Path ?? '';
  const parts = currentPath.split(path.delimiter).filter((item) => item.trim().length > 0);
  // info 已在前部时不重复插入（避免 PATH 无限增长）
  const nextPath = parts[0] === nodeDir ? currentPath : [nodeDir, ...parts].join(path.delimiter);
  return { ...baseEnv, PATH: nextPath };
}
