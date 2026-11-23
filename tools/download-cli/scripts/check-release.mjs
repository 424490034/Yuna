import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

// 包根目录
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 发布前必须存在的元数据字段
const REQUIRED_FIELDS = [
  'name',
  'version',
  'description',
  'license',
  'repository',
  'homepage',
  'bugs',
  'keywords',
  'engines',
  'files',
  'bin',
];
// 打包必须包含的路径
const REQUIRED_FILES = ['bin', 'src', 'README.md', 'CHANGELOG.md', 'LICENSE'];
// 收集到的问题
const problems = [];

// 读取并解析 JSON 文件
function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

// 记录一条问题
function fail(message) {
  problems.push(message);
}

// 校验 package.json 中的发布元数据
function checkPackage(pkg) {
  if (pkg.private === true) {
    fail('package.json 仍标记为 private');
  }
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(String(pkg.name ?? ''))) {
    fail(`包名不合法：${pkg.name}`);
  }
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(String(pkg.version ?? ''))) {
    fail(`版本号不是合法 SemVer：${pkg.version}`);
  }
  for (const field of REQUIRED_FIELDS) {
    if (pkg[field] === undefined || pkg[field] === null || pkg[field] === '') {
      fail(`缺少字段：${field}`);
    }
  }
  for (const file of REQUIRED_FILES) {
    if (!Array.isArray(pkg.files) || !pkg.files.includes(file)) {
      fail(`files 未包含：${file}`);
    }
  }
  if (pkg.bin?.['yuna-download'] !== './bin/yuna-download.js') {
    fail('bin.yuna-download 必须指向 ./bin/yuna-download.js');
  }
}

// 校验发布必需脚本
function checkScripts(pkg) {
  for (const script of ['check', 'check:release', 'prepack', 'test']) {
    if (typeof pkg.scripts?.[script] !== 'string') {
      fail(`缺少脚本：${script}`);
    }
  }
}

// 校验 CLI 版本与包版本一致
function checkVersionSync(pkg) {
  const constantsPath = path.join(rootDir, 'src', 'constants.js');
  const constants = fs.readFileSync(constantsPath, 'utf8');
  const matched = constants.match(/CLI_VERSION\s*=\s*'([^']+)'/);
  if (!matched) {
    fail('src/constants.js 中未找到 CLI_VERSION');
    return;
  }
  if (matched[1] !== pkg.version) {
    fail(`CLI_VERSION（${matched[1]}）与 package.json version（${pkg.version}）不一致`);
  }
}

// 校验 bin 文件存在且带有可执行 shebang
function checkBin(pkg) {
  const binPath = path.join(rootDir, String(pkg.bin?.['yuna-download'] ?? ''));
  if (!fs.existsSync(binPath)) {
    fail('bin 入口文件不存在');
    return;
  }
  const firstLine = fs.readFileSync(binPath, 'utf8').split(/\r?\n/, 1)[0];
  if (firstLine !== '#!/usr/bin/env node') {
    fail('bin 入口文件缺少 node shebang');
  }
}

// 执行全部发布检查
function main() {
  const pkg = readJson(path.join(rootDir, 'package.json'));
  checkPackage(pkg);
  checkScripts(pkg);
  checkVersionSync(pkg);
  checkBin(pkg);

  if (problems.length > 0) {
    for (const problem of problems) {
      process.stderr.write(`release check failed: ${problem}\n`);
    }
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`release check passed: ${pkg.name}@${pkg.version}\n`);
}

main();
