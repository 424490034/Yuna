/**
 * postinstall 脚本：修复 better-sqlite3 原生模块编译路径
 * 解决 Electron 环境下 bindings 模块找不到 .node 文件的问题
 *
 * 问题根因：
 * - better-sqlite3 编译输出到 build/Release/
 * - bindings 模块期望在 lib/binding/node-v{abi}-{platform}-{arch}/
 * - Electron 的 ABI 与系统 Node 不同，导致路径不匹配
 *
 * 解决方案：
 * - 动态检测 Electron 版本和 ABI
 * - 修改 binding.gyp 使编译输出到 bindings 期望的位置
 * - 使用 electron-rebuild 重新编译
 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const nodeAbi = require('node-abi');
const electronVersion = require('electron/package.json').version;

const MODULE_NAME = 'better-sqlite3';
const rootDir = path.resolve(__dirname, '..');
const modulePath = path.join(rootDir, 'node_modules', MODULE_NAME);
const bindingGypPath = path.join(modulePath, 'binding.gyp');

function getElectronAbi() {
  try {
    // 获取 Electron 的 ABI 版本
    console.log(`[postinstall] 检测到 Electron 版本: ${electronVersion}`);

    // 使用 node-abi 获取对应的 ABI
    const abi = nodeAbi.getAbi(electronVersion, 'electron');
    console.log(`[postinstall] Electron ABI: ${abi}`);
    return abi;
  } catch (e) {
    console.log('[postinstall] 无法动态检测 ABI，使用默认值 145');
    return '145';
  }
}

function getTargetPath(abi) {
  const platform = process.platform;
  const arch = process.arch;
  return `lib/binding/node-v${abi}-${platform}-${arch}`;
}

function createBindingGypContent(targetPath) {
  return `# ===
# This is the main GYP file, which builds better-sqlite3 with SQLite itself.
# ===

{
  'includes': ['deps/common.gypi'],
  'targets': [
    {
      'target_name': 'better_sqlite3',
      'dependencies': ['deps/sqlite3.gyp:sqlite3'],
      'sources': ['src/better_sqlite3.cpp'],
      'cflags_cc': ['-std=c++20'],
      'xcode_settings': {
        'OTHER_CPLUSPLUSFLAGS': ['-std=c++20', '-stdlib=libc++'],
      },
      'msvs_settings': {
        'VCCLCompilerTool': {
          'AdditionalOptions': [
            '/std:c++20',
          ],
        },
      },
      'conditions': [
        ['OS=="linux"', {
          'ldflags': [
            '-Wl,-Bsymbolic',
            '-Wl,--exclude-libs,ALL',
          ],
        }],
      ],
      'configurations': {
        'Debug': {
          'product_dir': '${targetPath}'
        },
        'Release': {
          'product_dir': '${targetPath}'
        }
      },
    },
    {
      'target_name': 'test_extension',
      'dependencies': ['deps/sqlite3.gyp:sqlite3'],
      'conditions': [['sqlite3 == ""', { 'sources': ['deps/test_extension.c'] }]],
    },
  ],
}
`;
}

function fixBetterSqlite3() {
  if (!fs.existsSync(modulePath)) {
    console.log('[postinstall] better-sqlite3 未安装，跳过');
    return;
  }

  if (!fs.existsSync(bindingGypPath)) {
    console.log('[postinstall] binding.gyp 不存在，跳过');
    return;
  }

  const abi = getElectronAbi();
  const targetPath = getTargetPath(abi);
  const content = fs.readFileSync(bindingGypPath, 'utf8');
  const expectedContent = createBindingGypContent(targetPath);

  if (content === expectedContent) {
    console.log(`[postinstall] better-sqlite3 路径已修复到 ${targetPath}，跳过`);
  } else {
    fs.writeFileSync(bindingGypPath, expectedContent);
    console.log(`[postinstall] better-sqlite3 binding.gyp 已修复，输出到 ${targetPath}`);
  }

  // 确保目标目录存在
  const targetDir = path.join(modulePath, targetPath);
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  // 查找已有的编译产物
  const possibleSourcePaths = [
    path.join(modulePath, 'build/Release/better_sqlite3.node'),
    path.join(modulePath, targetPath, 'better_sqlite3.node'),
  ];

  let sourceFile = null;
  for (const p of possibleSourcePaths) {
    if (fs.existsSync(p)) {
      sourceFile = p;
      console.log(`[postinstall] 找到已有编译产物: ${p}`);
      break;
    }
  }

  // 判断 build/Release 下的产物是否针对当前 Electron ABI 编译
  // better-sqlite3 的 install 脚本会下载系统 Node 的 prebuilt（ABI 与 Electron 不同），
  // 只有当前系统 Node 的 ABI 与 Electron ABI 一致时，build/Release 产物才可直接复用
  function isBuildReleaseAbiCompatible(filePath) {
    if (!filePath.includes('build')) {
      // lib/binding/node-v{abi}-... 路径本身已携带 ABI，postinstall 生成时即按 Electron ABI 写入
      return true;
    }
    const nodeAbiVersion = process.versions.modules;
    const compatible = nodeAbiVersion === String(abi);
    console.log(
      `[postinstall] build/Release 产物 ABI 校验: 系统 Node ABI=${nodeAbiVersion}, Electron ABI=${abi}, ${compatible ? '兼容' : '不兼容（prebuilt 为系统 Node 编译，不可复用）'}`
    );
    return compatible;
  }

  const targetFile = path.join(targetDir, 'better_sqlite3.node');

  if (
    sourceFile &&
    isBuildReleaseAbiCompatible(sourceFile) &&
    fs.existsSync(targetFile) &&
    fs.statSync(sourceFile).mtimeMs <= fs.statSync(targetFile).mtimeMs
  ) {
    console.log('[postinstall] 编译产物已存在且最新，跳过编译');
  } else if (sourceFile && isBuildReleaseAbiCompatible(sourceFile)) {
    // 复制已有的编译产物到目标位置
    fs.copyFileSync(sourceFile, targetFile);
    console.log('[postinstall] 已有编译产物已复制到目标位置');
  } else {
    // 需要重新编译
    console.log('[postinstall] 正在重新编译 better-sqlite3...');

    // 清理旧的编译产物
    const buildDir = path.join(modulePath, 'build');
    if (fs.existsSync(buildDir)) {
      fs.rmSync(buildDir, { recursive: true, force: true });
    }

    try {
      execSync('pnpm exec electron-rebuild -f -o better-sqlite3', {
        cwd: rootDir,
        stdio: 'inherit',
      });

      // 编译后复制到目标位置
      const compiled = path.join(modulePath, 'build/Release/better_sqlite3.node');
      if (fs.existsSync(compiled)) {
        fs.copyFileSync(compiled, targetFile);
        console.log('[postinstall] 编译完成，.node 文件已复制到 lib/binding/');
      } else {
        // 尝试其他可能的位置
        const releaseDir = path.join(modulePath, 'build/Release');
        if (fs.existsSync(releaseDir)) {
          const files = fs.readdirSync(releaseDir);
          const nodeFile = files.find(f => f.endsWith('.node') && f.includes('better_sqlite3'));
          if (nodeFile) {
            fs.copyFileSync(path.join(releaseDir, nodeFile), targetFile);
            console.log(`[postinstall] 编译完成，${nodeFile} 已复制到 lib/binding/`);
          }
        }
      }
    } catch (e) {
      console.error('[postinstall] 编译失败:', e.message);
    }
  }
}

fixBetterSqlite3();
console.log('[postinstall] better-sqlite3 处理完成');
