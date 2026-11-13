#!/usr/bin/env node
import { main } from '../src/cli.js';

// 最低 Node.js 版本要求
const REQUIRED_NODE_MAJOR = 22;
const major = Number(process.versions.node.split('.')[0]);

if (!Number.isFinite(major) || major < REQUIRED_NODE_MAJOR) {
  process.stderr.write(
    `error [NODE_VERSION]: 需要 Node.js ${REQUIRED_NODE_MAJOR}+，当前 ${process.versions.node}\n`,
  );
  process.exitCode = 2;
} else {
  const code = await main(process.argv.slice(2));
  process.exitCode = code;
}
