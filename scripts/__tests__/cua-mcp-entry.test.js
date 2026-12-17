/**
 * @jest-environment node
 */
/**
 * CUA MCP 独立入口用例：开发态 --help 可用、打包态启动器从 app.asar 加载主模块、
 * 依赖包 @deepseek-ai/dsh-cmdline 可解析。
 */
const { existsSync, mkdtempSync, mkdirSync, copyFileSync, rmSync, writeFileSync, readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { spawnSync } = require('node:child_process');

// 仓库根目录
const repoRoot = resolve(__dirname, '..', '..');
// 开发态启动脚本路径
const launcherPath = join(repoRoot, 'scripts', 'dsh-cua-mcp.mjs');
// 打包态主模块路径（需进入 app.asar）
const mainModulePath = join(repoRoot, 'scripts', 'dsh-cua-mcp-main.mjs');

describe('CUA MCP 独立入口', () => {
  test('开发态 --help 输出命令帮助并正常退出', () => {
    const result = spawnSync(process.execPath, [launcherPath, '--help'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 60000,
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Usage:');
    expect(result.stdout).toContain('Computer Use');
  }, 70000);

  test('打包态启动器从 app.asar 内加载主模块并透传参数', async () => {
    // Electron 可执行文件路径（ELECTRON_RUN_AS_NODE 模式承载主模块）
    const electronRoot = join(repoRoot, 'node_modules', 'electron');
    const electronRelative = existsSync(join(electronRoot, 'path.txt'))
      ? readFileSync(join(electronRoot, 'path.txt'), 'utf8').trim()
      : '';
    const electronPath = electronRelative ? join(electronRoot, 'dist', electronRelative) : '';
    if (!existsSync(electronPath)) {
      return;
    }
    const tempRoot = mkdtempSync(join(tmpdir(), 'cua-mcp-packaged-'));
    try {
      const appDir = join(tempRoot, 'app');
      mkdirSync(join(appDir, 'scripts'), { recursive: true });
      writeFileSync(join(appDir, 'package.json'), JSON.stringify({ name: 'fixture-app', type: 'module' }));
      writeFileSync(
        join(appDir, 'scripts', 'dsh-cua-mcp-main.mjs'),
        'console.log("PACKAGED_MARKER:" + process.argv.slice(2).join(","));\n',
      );
      const asarPath = join(tempRoot, 'resources', 'app.asar');
      mkdirSync(join(tempRoot, 'resources', 'binaries'), { recursive: true });
      await require('@electron/asar').createPackage(appDir, asarPath);
      const packagedLauncher = join(tempRoot, 'resources', 'binaries', 'dsh-cua-mcp.mjs');
      copyFileSync(launcherPath, packagedLauncher);

      const result = spawnSync(electronPath, [packagedLauncher, '--probe'], {
        cwd: repoRoot,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        encoding: 'utf8',
        timeout: 60000,
      });

      expect(result.status).toBe(0);
      expect(result.stdout).toContain('PACKAGED_MARKER:--probe');
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  }, 70000);

  test('dsh-cmdline 依赖可解析且主模块进入打包文件清单', () => {
    const cmdlinePackage = require.resolve('@deepseek-ai/dsh-cmdline/package.json');
    expect(existsSync(cmdlinePackage)).toBe(true);
    const rootPackage = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
    expect(rootPackage.build.files).toContain('scripts/dsh-cua-mcp-main.mjs');
    expect(existsSync(mainModulePath)).toBe(true);
  });

  test('独立入口默认 consent 为 elicit（未设置环境变量时走人工确认）', () => {
    // CUA MCP profile 组合文件
    const patchPath = join(
      repoRoot,
      'node_modules',
      '@deepseek-ai',
      'dsh-cua-mcp',
      'cordis.patch.yml',
    );
    const patch = readFileSync(patchPath, 'utf8');
    expect(patch).toContain("consent: !!js process.env.DSH_CUA_CONSENT ?? 'elicit'");
    // 未设置环境变量时 MCP 客户端可声明 elicitation 能力，默认走人工确认而非静默放行
    expect(patch).not.toContain("process.env.DSH_CUA_CONSENT ?? 'allow'");
  });
});
