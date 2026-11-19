/**
 * Research 执行测试辅助：临时项目目录与 node 步骤构造。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { ResearchExecutionStep } from '../../researchExecutionCore';

/**
 * 构造 node 步骤。
 * @param script 内联脚本
 * @returns 研究执行步骤
 */
export function nodeStep(script: string): ResearchExecutionStep {
  return { command: 'node', args: ['-e', script] };
}

/**
 * 创建临时项目目录。
 * @returns 目录绝对路径
 */
export function createTempProjectDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-research-exec-'));
}

/**
 * 删除临时项目目录。
 * @param dir 目录绝对路径
 */
export function removeTempProjectDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}
