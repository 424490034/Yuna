/** mock 数据 — 工作区 */

/** mock 当前工作区根路径 */
const CURRENT_ROOT = '/mock/workspace/demo';

/** mock 工作区数据（workspace:* 返回值） */
export const mockWorkspace = {
  /** 当前工作区根 */
  currentRoot: CURRENT_ROOT,
  /** 最近工作区列表 */
  recents: [
    { root: CURRENT_ROOT, name: 'demo', lastOpenedAt: new Date().toISOString() },
    { root: '/mock/workspace/yuan-platform', name: 'yuan-platform', lastOpenedAt: new Date().toISOString() },
  ],
  /** 文件列表（workspace:listFiles 返回的相对路径集合） */
  files: [
    'README.md',
    'package.json',
    'src/index.ts',
    'src/App.tsx',
    'src/components/Button.tsx',
    'src/components/Input.tsx',
    'src/hooks/useRequest.ts',
    'src/utils/format.ts',
    'docs/architecture.md',
    'docs/guide.md',
  ],
};
