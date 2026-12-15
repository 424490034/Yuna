#!/usr/bin/env node

/**
 * package-timer.mjs
 *
 * 打包计时脚本：
 *   阶段 1：清理构建目录（串行）
 *   阶段 2：预装技能打包（串行）→ Rust 内置 addon（串行）→ Vite 构建 + OpenClaw 打包 + OMP Worker 打包（并行）
 *   阶段 3：预打包处理（串行）
 *   阶段 4：Electron Builder 打包（串行）
 *
 * 用法：
 *   node scripts/package-timer.mjs                  打包当前平台（当前架构）
 *   node scripts/package-timer.mjs --win            打包 Windows
 *   node scripts/package-timer.mjs --mac            打包 macOS
 *   node scripts/package-timer.mjs --linux          打包 Linux
 *   node scripts/package-timer.mjs --win --x64      打包 Windows x64
 *   node scripts/package-timer.mjs --mac --arm64    打包 macOS arm64
 *   node scripts/package-timer.mjs --preflight      仅执行目标资源预检
 *   node scripts/package-timer.mjs --test           测试打包（跳过 OpenClaw、预装技能与 OMP Worker 打包）
 *   node scripts/package-timer.mjs --force-bundle   强制重新打包 OpenClaw（跳过缓存）
 *
 * 约束：一次只能指定一个平台和一个架构，避免跨平台产物混打。
 */

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import packageTarget from './package-target.cjs';
import packageResources from './package-resources.cjs';

const { resolveTarget, checkTargetResources, printPreflightResult } = packageTarget;
const { readBuildConfig, validateExtraResources, formatValidationReport } = packageResources;

// 当前脚本所在目录与项目根目录
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

// 打包子进程统一剔除 NODE_PATH：外部环境若把 NODE_PATH 指向其它已安装应用，
// 会污染打包期依赖解析（例如误解析到别的 app.asar.unpacked 下的原生包）
const buildEnv = { ...process.env };
delete buildEnv.NODE_PATH;

// 是否为测试模式（跳过 OpenClaw、预装技能与 OMP Worker 打包）
const isTestMode = process.argv.includes('--test');

// 是否强制重新打包 OpenClaw（跳过缓存）
const forceBundle = process.argv.includes('--force-bundle');

// 是否仅执行预检
const isPreflight = process.argv.includes('--preflight');

// 是否显示帮助
const isHelp = process.argv.includes('--help') || process.argv.includes('-h');

// 输出命令行帮助
function printUsage() {
  console.log('');
  console.log('用法: node scripts/package-timer.mjs [--win|--mac|--linux] [--x64|--arm64|--ia32] [--preflight] [--test]');
  console.log('');
  console.log('未指定平台时默认打包当前平台，未指定架构时默认当前平台对应架构。');
  console.log('一次只能指定一个平台和一个架构。');
  console.log('');
}

if (isHelp) {
  printUsage();
  process.exit(0);
}

// 解析单平台、单架构目标
let target;
try {
  target = resolveTarget(process.argv);
} catch (err) {
  console.error(`❌ ${err.message}`);
  printUsage();
  process.exit(1);
}

const platformLabel = `${target.platformId}-${target.arch}`;

// 发布策略：读取 PUBLISH 环境变量，默认 never（本地不发布）
// CI 环境设置 PUBLISH=always 触发自动发布到 GitHub Releases
const publishTarget = process.env.PUBLISH || 'never';

// 仅预检模式：校验目标平台必需资源后退出，不触发构建
if (isPreflight) {
  const result = checkTargetResources(target, ROOT);
  printPreflightResult(target, result);
  // 预检阶段构建产物尚未生成，只校验源码侧 extraResources 与安装布局
  const layout = validateExtraResources({
    buildConfig: readBuildConfig(ROOT),
    platformId: target.platformId,
    root: ROOT,
    arch: target.arch,
  });
  console.log(formatValidationReport(layout));
  if (!result.ok || !layout.ok) {
    console.log('❌ 预检失败：请先补齐缺失资源，再执行打包');
    process.exit(1);
  }
  console.log('✅ 预检通过');
  process.exit(0);
}

/**
 * 将毫秒数格式化为可读的中文耗时字符串
 * 小于 1 秒显示毫秒，小于 1 分钟显示秒（带一位小数），否则显示时分秒
 */
function formatDuration(ms) {
  if (ms < 1000) {
    return `${Math.round(ms)} 毫秒`;
  }

  const totalSeconds = ms / 1000;

  // 小于 1 分钟，展示秒（保留一位小数）
  if (totalSeconds < 60) {
    return `${totalSeconds.toFixed(1)} 秒`;
  }

  const totalSecondsInt = Math.floor(totalSeconds);
  const hours = Math.floor(totalSecondsInt / 3600);
  const minutes = Math.floor((totalSecondsInt % 3600) / 60);
  const seconds = totalSecondsInt % 60;

  // 超过 1 小时，展示时分秒
  if (hours > 0) {
    return `${hours} 小时 ${minutes} 分 ${seconds} 秒`;
  }

  // 1~59 分钟，展示分秒
  return `${minutes} 分 ${seconds} 秒`;
}

/**
 * 串行执行单个命令（同步），返回耗时记录
 */
function runSerial(name, cmd) {
  console.log(`▶️  ${name} ...`);
  const start = Date.now();
  const result = spawnSync(cmd, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: true,
    env: buildEnv,
  });
  const cost = Date.now() - start;

  if (result.status !== 0) {
    console.log('');
    console.error(`❌ ${name} 失败（退出码 ${result.status}），耗时 ${formatDuration(cost)}`);
    console.error('💥 打包中断');
    process.exit(result.status || 1);
  }

  console.log(`✅ ${name} 完成，耗时 ${formatDuration(cost)}`);
  console.log('');

  return { name, cost };
}

/**
 * 清理构建目录并校验删除结果
 * Windows 下 rd 遇到被占用文件时仍可能返回 0，因此不能只依赖退出码
 */
function cleanBuildTargets(targets) {
  // 清理命令使用平台原生命令：Windows 下 rd /s /q 批量删除海量小文件比 rimraf 快数倍
  const cleanCmd =
    process.platform === 'win32'
      ? targets
          .map((target) => {
            const winPath = target.replace(/\//g, '\\');
            return `if exist "${winPath}" rd /s /q "${winPath}"`;
          })
          .join(' & ')
      : `rm -rf ${targets.join(' ')}`;

  const record = runSerial('清理构建目录', cleanCmd);

  // 退出码不可信，逐个校验目标目录是否真的被删除
  const remaining = targets.filter((target) => existsSync(join(ROOT, target)));
  if (remaining.length === 0) {
    return record;
  }

  console.warn(`⚠️  目录未完全删除，回退 Node 清理: ${remaining.join(', ')}`);
  for (const target of remaining) {
    try {
      rmSync(join(ROOT, target), {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 200,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`❌ 无法删除 ${target}: ${message}`);
      console.error('💥 请关闭占用该目录的 dev 实例或 Electron 进程后重试');
      process.exit(1);
    }

    // 回退删除后再次校验，残留会混入 app.asar 导致安装包膨胀
    if (existsSync(join(ROOT, target))) {
      console.error(`❌ ${target} 仍然存在，继续打包会混入陈旧构建产物`);
      console.error('💥 请关闭占用该目录的 dev 实例或 Electron 进程后重试');
      process.exit(1);
    }
  }

  return record;
}

/**
 * 并行执行多个命令，每个命令的输出按行添加前缀标识
 * @param {Array<{name: string, cmd: string}>} tasks - 并行任务列表
 * @returns {Promise<Array<{name: string, cost: number}>>} 各任务耗时记录
 */
async function runParallel(tasks) {
  const labels = tasks.map((t) => t.name).join(' | ');
  console.log(`⏳ 并行执行: ${labels} ...`);
  console.log('');

  const promises = tasks.map((task) => {
    return new Promise((resolve, reject) => {
      const child = spawn(task.cmd, {
        cwd: ROOT,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: true,
        env: task.env ? { ...buildEnv, ...task.env } : buildEnv,
      });

      // 前缀标识，用于区分并行任务的输出
      const prefix = `  [${task.name}] `;

      // 行缓冲区，确保按行输出而非按 chunk
      let stdoutBuf = '';
      let stderrBuf = '';

      child.stdout?.on('data', (data) => {
        stdoutBuf += data.toString();
        const lines = stdoutBuf.split('\n');
        // 最后一段可能不完整，保留在缓冲区
        stdoutBuf = lines.pop() || '';
        for (const line of lines) {
          if (line.trim()) {
            process.stdout.write(prefix + line + '\n');
          }
        }
      });

      child.stderr?.on('data', (data) => {
        stderrBuf += data.toString();
        const lines = stderrBuf.split('\n');
        stderrBuf = lines.pop() || '';
        for (const line of lines) {
          if (line.trim()) {
            process.stderr.write(prefix + line + '\n');
          }
        }
      });

      child.on('close', (code) => {
        // 刷新缓冲区中剩余的不完整行
        if (stdoutBuf.trim()) {
          process.stdout.write(prefix + stdoutBuf + '\n');
        }
        if (stderrBuf.trim()) {
          process.stderr.write(prefix + stderrBuf + '\n');
        }

        const cost = Date.now() - (task._start || Date.now());
        if (code === 0) {
          console.log(`✅ ${task.name} 完成，耗时 ${formatDuration(cost)}`);
          resolve({ name: task.name, cost });
        } else if (task.optional) {
          // 可选任务失败不阻断打包（如词表源站不可达），运行期自动降级
          console.warn(`⚠️  ${task.name} 失败（退出码 ${code}），跳过且不阻断打包，耗时 ${formatDuration(cost)}`);
          resolve({ name: task.name, cost });
        } else {
          console.error(`❌ ${task.name} 失败（退出码 ${code}），耗时 ${formatDuration(cost)}`);
          reject(new Error(`${task.name} 失败（退出码 ${code}）`));
        }
      });

      child.on('error', (err) => {
        reject(new Error(`${task.name} 启动失败: ${err.message}`));
      });
    });
  });

  const results = await Promise.all(promises);
  console.log('');
  return results;
}

// ── 主流程 ────────────────────────────────────────────────────────────────────

console.log('');
console.log(`🚀 开始打包（Yuna）[平台: ${platformLabel}]${isTestMode ? ' [测试模式]' : ''}`);
console.log('========================================');
console.log('');

const records = [];

// 记录整体开始时间
const startedAt = Date.now();

try {
  // 阶段 1：清理构建目录（串行）
  // 清理目标为 release/build 与 dist-electron
  // dist-electron 必须清理的原因：主进程与预加载的构建未开启 emptyOutDir，
  // 历次构建的 hash 产物会残留其中，并在打包时被一并收入 app.asar（实测累积近 700 MB）
  // 该目录同时是 Vite 构建的输出目录，因此清理必须先于构建完成，不能与其并行
  records.push(cleanBuildTargets(['release/build', 'dist-electron']));

  // 预装技能打包改为串行、先于并行构建执行：
  // Vite 构建配置加载时会按输入指纹同步同一产物目录（build/preinstalled-skills），
  // 与独立的技能打包任务并行运行会互相清除/复制产物，触发瞬时 ENOENT 中断打包。
  // 此处先串行产出完整产物，随后 Vite 构建以 SKIP_PREINSTALLED_SKILLS=1 仅按指纹复用，
  // 避免重复构建与并发写冲突。
  if (!isTestMode) {
    records.push(runSerial('打包预装技能', 'node scripts/bundle-preinstalled-skills.mjs'));
  }

  // Rust 内置 addon 必须在并行阶段前串行完成：
  // 打包固定使用 release 档位（LTO fat + strip），避免把未裁剪 addon 打进安装包；
  // addon 产物经 build/ide/vendor 供后续 OMP Worker 打包消费，需早于并行任务。
  records.push(
    runSerial(
      'Rust 内置 addon',
      'pnpm exec tsx scripts/ide-rust/build.ts --ensure --profile release',
    ),
  );

  // 构建后立即加载校验：dlopen 探测导出与版本 stamp，防止坏产物进入后续打包
  records.push(
    runSerial(
      'Rust 内置 addon 校验',
      'pnpm exec tsx scripts/ide-rust/verify.ts',
    ),
  );

  // info OSA 服务端（vendored rust/osa）：release 构建并复制进 extraResources 源目录。
  // info 生产 osaServerHost 按 resourcesPath/binaries/osa-server/osa-server.exe 解析，
  // info 缺失时 Super Agent 窗口后端起不来、页面卡启动页，故打包必须显式产出。
  records.push(
    runSerial(
      'OSA 服务端构建',
      `node scripts/build-osa-server.mjs --platform ${target.platformKey} --arch ${target.arch}`,
    ),
  );

  // info CUA 共享纹理原生插件（hop/ingress/frame-forwarding）：按目标平台架构编译进 resources/binaries。
  if (target.platformKey === 'win' || target.platformKey === 'mac') {
    records.push(
      runSerial('CUA 共享纹理原生构建', `node scripts/build-cua-native.mjs --arch ${target.arch}`),
    );
    // info CUA 平台 helper（app-cast / cua-animations）原生构建
    records.push(
      runSerial('CUA 平台 helper 构建', `node scripts/build-cua-helpers.mjs --arch ${target.arch}`),
    );
    // info CUA 四类产物与 MCP 启动入口汇集到 resources/binaries/<platform>-<arch>
    records.push(
      runSerial(
        'CUA 产物落位',
        `node scripts/stage-cua-artifacts.mjs --platform ${target.platformKey} --arch ${target.arch}`,
      ),
    );
  }

  // 阶段 2：构建任务并行执行
  const parallelTasks = [
    // SKIP 预装技能：产物已在上方串行生成，Vite 加载配置时仅做指纹校验并复用，避免二次构建与并发写冲突
    { name: 'Vite 构建', cmd: 'pnpm run build', env: { SKIP_PREINSTALLED_SKILLS: '1' } },
  ];

  // 国产四族 tokenizer 词表检查与安装（下载 + SHA-256 校验，已就位时仅校验秒级完成）
  // afterPack 阶段从本地缓存复制词表进产物；缺失仅出警告且运行期降级近似计数，故失败不阻断打包
  parallelTasks.push({
    name: 'Tokenizer 词表',
    cmd: 'node scripts/build-tokenizer-tables.mjs',
    optional: true,
  });

  // 扩展宿主（Node 进程）bundle：由 VS Code 上游源码编译产出 extHostNodeMain.mjs，
  // 与 Vite 产出的子进程入口同目录（dist-electron/ext-host-node）。
  // 必须在阶段 1 清理 dist-electron 之后重新构建：否则宿主 bundle 会被清理掉，
  // 生产包缺少它，Node 扩展宿主在生产环境无法启动。
  // 与 Vite 并行安全：两者输出同目录下的不同文件（Vite 子进程入口已设 emptyOutDir=false）。
  //
  // 该任务同时产出内置扩展（Node 版 typescript-language-features）：随应用分发，提供 TS/JS
  // 语言特性（tsserver 的补全 / 诊断 / 悬停，以及扩展声明的 typescriptServerPlugins ——
  // styled-components 的 CSS 属性补全即依赖 @styled/typescript-styled-plugin）。
  // 同样必须在阶段 1 清理 dist-electron 之后重建，否则生产包缺少它、Node 扩展宿主里没有
  // tslf 可用（表现为 .tsx 内无 TS 补全与 CSS 属性补全）。
  // build.mjs 末尾会串行调用 build-tslf.mjs，故此处不再单列该脚本的并行任务：
  // 两份构建会争用同一 vendor 隔离目录（vendor/ext-host-node/tslf-build）与源码缓存，
  // 并发 npm install 在同一 node_modules 内做替换式安装，Windows 下必报 ENOTEMPTY 中断打包。
  parallelTasks.push({ name: '构建扩展宿主', cmd: 'node scripts/ext-host-node/build.mjs' });

  // 完整打包模式才需要 OpenClaw、预装技能与 OMP Worker
  if (!isTestMode) {
    const openclawCmd = forceBundle
      ? 'node scripts/bundle-openclaw.mjs --force-bundle'
      : 'node scripts/bundle-openclaw.mjs';

    parallelTasks.push(
      { name: '打包 OpenClaw', cmd: openclawCmd },
      { name: '打包 OMP Worker', cmd: 'node scripts/bundle-ide-tool.mjs' },
    );
  }

  // 为并行任务设置起始时间
  const parallelStartTime = Date.now();
  for (const task of parallelTasks) {
    task._start = parallelStartTime;
  }

  const parallelResults = await runParallel(parallelTasks);
  records.push(...parallelResults);

  // 构建产物复核：安装布局与产物文件必须就位（测试模式跳过未构建的 Worker）
  const layout = validateExtraResources({
    buildConfig: readBuildConfig(ROOT),
    platformId: target.platformId,
    root: ROOT,
    arch: target.arch,
    requireBuildOutputs: !isTestMode,
  });
  console.log(formatValidationReport(layout));
  if (!layout.ok) {
    throw new Error('打包资源布局校验失败');
  }
  console.log('');

  // 阶段 3：预打包处理（串行，依赖前面所有构建产物）
  records.push(runSerial('预打包处理', 'pnpm run prepackage'));

  // 阶段 4：Electron Builder 打包（串行）
  // PUBLISH 环境变量控制发布行为：本地默认 never，CI 设 PUBLISH=always 自动发布
  const platformArgs = target.electronArgs.join(' ');
  const ebCmd = `pnpm exec electron-builder build ${platformArgs} --publish ${publishTarget}`;
  records.push(runSerial(`Electron Builder 打包 (publish=${publishTarget}, platform=${platformLabel})`, ebCmd));
} catch (err) {
  const elapsed = Date.now() - startedAt;
  console.error('💥 打包中断');
  console.error(`   原因: ${err.message}`);
  console.error(`   已耗时: ${formatDuration(elapsed)}`);
  process.exit(1);
}

// ── 汇总输出 ──────────────────────────────────────────────────────────────────

const totalCost = Date.now() - startedAt;

console.log('========================================');
console.log(`📊 打包完成，总耗时：${formatDuration(totalCost)}`);
console.log('');
console.log('各阶段耗时明细：');

// 计算名称最大宽度用于对齐
const nameWidth = Math.max(...records.map((r) => r.name.length));

records.forEach((r, i) => {
  const idx = `${i + 1}.`;
  console.log(`  ${idx.padEnd(4)} ${r.name.padEnd(nameWidth)}  ${formatDuration(r.cost)}`);
});

console.log('========================================');
console.log('');
