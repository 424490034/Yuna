#!/usr/bin/env node

/**
 * 打包浏览器扩展发布产物：
 * - 生成 Chrome/Edge 与 Firefox 解压目录及 zip 包
 * - 校验清单、版本、必需文件与浏览器差异
 * - 输出每个包的 SHA-256 与文件清单
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, sep } from 'node:path';
import {
  OUTPUT_DIR,
  ROOT,
  SOURCE_DIR,
  collectReferencedFiles,
  copyPackageDirs,
  fail,
  listFiles,
  readJson,
} from './lib/download-extension-files.mjs';
import {
  buildZip,
  validateFileList,
  validateManifest,
} from './lib/download-extension-validate.mjs';

// 安全桥构建脚本
const SECURE_BUILD_SCRIPT = join(
  ROOT,
  'scripts/build-download-extension-secure.mjs',
);

// 各浏览器打包配置
const FLAVORS = [
  {
    key: 'chrome',
    label: 'Chrome/Edge',
    manifestFile: 'manifest.chrome.json',
  },
  {
    key: 'firefox',
    label: 'Firefox',
    manifestFile: 'manifest.firefox.json',
  },
];

// 帮助信息
const USAGE = `用法：node scripts/package-download-extension.mjs [--help]

执行步骤：
  1. 运行 build:extension-secure 生成 vendor/secure-bridge.js
  2. 生成 dist-download-extension/chrome 与 firefox 解压目录
  3. 生成对应 zip 包并校验内容
  4. 输出 SHA-256、文件清单与 build-report.json

约束：
  - 扩展清单版本必须与根 package.json 版本一致
  - 不包含测试文件、临时文件与源清单副本
  - 不生成商店签名，也不写入原生主机 ID

选项：
  -h, --help  显示本帮助并退出
`;

/**
 * 运行安全桥构建
 * @returns {void}
 */
function runSecureBuild() {
  process.stdout.write('[package-extension] 构建 vendor/secure-bridge.js ...\n');
  const result = spawnSync(process.execPath, [SECURE_BUILD_SCRIPT], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    fail(`安全桥构建失败（退出码 ${result.status ?? 'unknown'}）`);
  }
  if (!existsSync(join(SOURCE_DIR, 'vendor/secure-bridge.js'))) {
    fail('安全桥产物缺失：vendor/secure-bridge.js');
  }
}

/**
 * 打包单个浏览器形态
 * @param {{ flavor: { key: string; label: string; manifestFile: string }; version: string }} input 打包入参
 * @returns {Promise<Record<string, unknown>>}
 */
async function packageFlavor({ flavor, version }) {
  const packageDir = join(OUTPUT_DIR, flavor.key);
  mkdirSync(packageDir, { recursive: true });
  copyPackageDirs(packageDir);

  const manifestSource = join(SOURCE_DIR, flavor.manifestFile);
  const manifest = readJson(manifestSource);
  if (manifest.version !== version) {
    fail(
      `版本不一致：${flavor.manifestFile}=${manifest.version}，package.json=${version}`,
    );
  }
  validateManifest({ flavor: flavor.key, manifest });
  copyFileSync(manifestSource, join(packageDir, 'manifest.json'));

  const files = listFiles(packageDir);
  validateFileList(files);

  const missing = collectReferencedFiles(manifest).filter(
    (file) => !files.includes(file),
  );
  if (missing.length > 0) {
    fail(`${flavor.label} 清单引用的文件缺失：${missing.join(', ')}`);
  }

  const buffer = await buildZip({ packageDir, files });
  const zipName = `yuna-download-extension-${flavor.key}-${version}.zip`;
  writeFileSync(join(OUTPUT_DIR, zipName), buffer);
  const sha256 = createHash('sha256').update(buffer).digest('hex');

  process.stdout.write(`\n[package-extension] ${flavor.label}\n`);
  process.stdout.write(`  目录：${relative(ROOT, packageDir)}\n`);
  process.stdout.write(`  压缩包：${relative(ROOT, join(OUTPUT_DIR, zipName))}\n`);
  process.stdout.write(`  大小：${buffer.length} 字节\n`);
  process.stdout.write(`  SHA-256：${sha256}\n`);
  process.stdout.write(`  文件清单（${files.length}）：\n`);
  for (const file of files) {
    const bytes = statSync(join(packageDir, file)).size;
    process.stdout.write(`    ${file}（${bytes} 字节）\n`);
  }

  return {
    flavor: flavor.key,
    label: flavor.label,
    manifest: flavor.manifestFile,
    version,
    directory: relative(ROOT, packageDir).split(sep).join('/'),
    zip: zipName,
    bytes: buffer.length,
    sha256,
    files,
  };
}

/**
 * 打包入口
 * @returns {Promise<void>}
 */
async function main() {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    process.stdout.write(USAGE);
    return;
  }

  runSecureBuild();

  const packageJson = readJson(join(ROOT, 'package.json'));
  const version = packageJson.version;
  if (typeof version !== 'string' || !version) {
    fail('根 package.json 缺少版本号');
  }

  rmSync(OUTPUT_DIR, { recursive: true, force: true });
  mkdirSync(OUTPUT_DIR, { recursive: true });

  const packages = [];
  for (const flavor of FLAVORS) {
    packages.push(await packageFlavor({ flavor, version }));
  }

  writeFileSync(
    join(OUTPUT_DIR, 'build-report.json'),
    `${JSON.stringify({ version, packages }, null, 2)}\n`,
  );
  writeFileSync(
    join(OUTPUT_DIR, 'SHA256SUMS.txt'),
    `${packages.map((item) => `${item.sha256}  ${item.zip}`).join('\n')}\n`,
  );

  process.stdout.write(
    `\n[package-extension] 校验通过：清单可解析、版本一致（${version}）、必需文件齐全、Chrome/Firefox 差异正确\n`,
  );
  process.stdout.write(
    `[package-extension] 输出目录：${relative(ROOT, OUTPUT_DIR)}\n`,
  );
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`[package-extension] 失败：${message}\n`);
  process.exitCode = 1;
});
