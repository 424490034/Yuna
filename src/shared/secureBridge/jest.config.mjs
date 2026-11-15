// 该目录测试需要转译 @noble ESM 依赖，故在基础配置上覆盖忽略规则
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const base = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf8')).jest;

export default {
  ...base,
  rootDir,
  transformIgnorePatterns: [
    'node_modules/(?!(?:\\.pnpm/(?:@noble\\+curves|@noble\\+hashes)@|(?:@noble/curves|@noble/hashes)/))',
  ],
};
