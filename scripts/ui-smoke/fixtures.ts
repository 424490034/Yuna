// UI 冒烟夹具：生成隔离工作区与大文本预览文件
import fs from 'node:fs';
import path from 'node:path';

// 冒烟夹具路径
export interface SmokeFixtures {
  // 打开终端用工作区根目录
  workspaceRoot: string;
  // 大文本预览文件绝对路径
  previewFileAbs: string;
}

// 预览文件名：计划文档后缀默认进入渲染预览
const PREVIEW_FILE_NAME = 'large-preview.plan.md';

// 生成大文本 Markdown 内容，标题唯一避免重复标题误判
export function buildLargePreviewMarkdown(sections = 1200): string {
  // 文档行集合
  const lines: string[] = ['# 大文本预览夹具', ''];
  for (let index = 1; index <= sections; index += 1) {
    lines.push(`## 区段 ${index}`);
    lines.push('');
    lines.push(`第 ${index} 段内容用于验证大文本预览在明暗主题下的排版与滚动表现。`);
    lines.push('');
  }
  return lines.join('\n');
}

// 确保夹具目录与文件存在
export function ensureSmokeFixtures(baseDir: string): SmokeFixtures {
  // 工作区根目录
  const workspaceRoot = path.join(baseDir, 'workspace');
  fs.mkdirSync(workspaceRoot, { recursive: true });
  // 预览文件路径
  const previewFileAbs = path.join(workspaceRoot, PREVIEW_FILE_NAME);
  fs.writeFileSync(previewFileAbs, buildLargePreviewMarkdown());
  return { workspaceRoot, previewFileAbs };
}
