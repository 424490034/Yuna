// 13 步升级冒烟：隔离夹具工作区（搜索/Git/终端/LSP/审批共用）
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** 搜索用例唯一标记 */
export const SEARCH_MARKER = 'SMOKE13_SEARCH_MARKER';

/** 终端回显标记 */
export const TERMINAL_MARKER = 'SMOKE13-TERMINAL-OK';

/** LSP 错误文件相对路径 */
export const LSP_REL_PATH = 'src/lsp-error.ts';

/** LSP 错误文件内容（字符串赋给 number，保证 TypeScript 报错） */
const LSP_ERROR_CONTENT = 'export const smoke13LspError: number = "SMOKE13_LSP_ERROR";\n';

/**
 * 创建隔离夹具工作区并初始化为 git 仓库
 * @param {string} baseDir 缓存目录
 */
export function createFixtureWorkspace(baseDir) {
  // 带时间戳的工作区根
  const root = path.join(baseDir, `workspace-${Date.now()}`);
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.mkdirSync(path.join(root, 'notes'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'README.md'),
    '# SMOKE13 Fixture\n\n用于 13 步升级冒烟，可安全删除。\n',
    'utf8',
  );
  fs.writeFileSync(
    path.join(root, 'src', 'search-target.ts'),
    `export const smoke13SearchMarker = '${SEARCH_MARKER}';\n`,
    'utf8',
  );
  fs.writeFileSync(path.join(root, LSP_REL_PATH), LSP_ERROR_CONTENT, 'utf8');
  fs.writeFileSync(path.join(root, 'notes', 'todo.md'), '- [ ] smoke13\n', 'utf8');

  // git 初始化结果
  let gitReady = false;
  // git 失败原因
  let gitError = '';
  try {
    execFileSync('git', ['init'], { cwd: root, stdio: 'ignore', windowsHide: true });
    execFileSync('git', ['add', '.'], { cwd: root, stdio: 'ignore', windowsHide: true });
    execFileSync(
      'git',
      ['-c', 'user.email=smoke13@local', '-c', 'user.name=smoke13', 'commit', '-m', 'smoke13 fixture'],
      { cwd: root, stdio: 'ignore', windowsHide: true },
    );
    gitReady = true;
    // 提交后制造未跟踪文件，保证 git:status 有可观测改动
    fs.writeFileSync(path.join(root, 'notes', 'dirty.md'), `- [ ] dirty ${Date.now()}\n`, 'utf8');
  } catch (error) {
    gitError = error instanceof Error ? error.message : String(error);
  }

  return {
    root,
    gitReady,
    gitError,
    searchMarkerFile: path.join(root, 'src', 'search-target.ts'),
    lspFile: path.join(root, LSP_REL_PATH),
    approvalFile: path.join(root, 'approval-ok.txt'),
    lspContent: LSP_ERROR_CONTENT,
    searchMarker: SEARCH_MARKER,
    terminalMarker: TERMINAL_MARKER,
    lspRelPath: LSP_REL_PATH,
  };
}

/** 删除夹具工作区，失败不影响报告落盘 */
export function removeFixtureWorkspace(root) {
  try {
    fs.rmSync(root, { recursive: true, force: true });
  } catch {
    // 忽略删除失败
  }
}
