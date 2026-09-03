/** mock 数据 — 文件内容 */

/** mock 文件内容存储（fs:readFile / fs:readTextPreview 返回值） */
export const mockFsFiles: Array<[string, string]> = [
  [
    'README.md',
    '# Demo 工作区\n\n这是一个用于 Async 迁移验证的 mock 工作区。\n\n## 结构\n\n- src/ 源码\n- docs/ 文档\n',
  ],
  [
    'package.json',
    '{\n  "name": "mock-demo",\n  "version": "0.1.0",\n  "scripts": {\n    "dev": "vite"\n  }\n}\n',
  ],
  [
    'src/index.ts',
    "// 入口文件\nexport const main = (): void => {\n  // eslint-disable-next-line no-console\n  console.log('demo');\n};\n",
  ],
  [
    'src/App.tsx',
    "import React from 'react';\n\n// 应用根组件\nexport const App = (): React.ReactElement => {\n  return <div>demo</div>;\n};\n",
  ],
];
