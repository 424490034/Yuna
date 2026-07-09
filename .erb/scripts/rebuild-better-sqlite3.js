/* eslint-disable @typescript-eslint/no-require-imports */
const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

function findPython() {
  const candidates = [
    { cmd: 'py -3 -c "import sys; print(sys.executable)"', type: 'py' },
    { cmd: 'python3 -c "import sys; print(sys.executable)"', type: 'python3' },
    { cmd: 'python -c "import sys; print(sys.executable)"', type: 'python' },
  ];
  for (const c of candidates) {
    try {
      const out = execSync(c.cmd, { stdio: 'pipe' }).toString().trim();
      if (out && fs.existsSync(out)) return out;
    } catch (_) {
      // ignore
    }
  }
  return null;
}

function findMSBuild() {
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const paths = [
    path.join(pf86, 'Microsoft Visual Studio', '2022', 'BuildTools', 'MSBuild', 'Current', 'Bin', 'MSBuild.exe'),
    path.join(pf86, 'Microsoft Visual Studio', '2022', 'Community', 'MSBuild', 'Current', 'Bin', 'MSBuild.exe'),
    path.join(pf86, 'Microsoft Visual Studio', '2019', 'BuildTools', 'MSBuild', 'Current', 'Bin', 'MSBuild.exe'),
    path.join(pf86, 'Microsoft Visual Studio', '2019', 'Community', 'MSBuild', 'Current', 'Bin', 'MSBuild.exe'),
  ];
  for (const p of paths) {
    if (fs.existsSync(p)) {
      const vsPath = p.includes('2022')
        ? p.split(path.sep).slice(0, p.split(path.sep).indexOf('MSBuild')).join(path.sep)
        : null;
      return { msbuild: p, vsVersion: p.includes('2022') ? '2022' : '2019', vsPath };
    }
  }
  const vswhere = path.join(pf86, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  if (fs.existsSync(vswhere)) {
    try {
      const installPath = execSync(
        `${vswhere} -latest -products * -requires Microsoft.Component.MSBuild -property installationPath`,
        { stdio: 'pipe' },
      )
        .toString()
        .trim();
      if (installPath) {
        const msbuildPath = path.join(installPath, 'MSBuild', 'Current', 'Bin', 'MSBuild.exe');
        if (fs.existsSync(msbuildPath)) {
          const vsVersion = installPath.includes('2022') ? '2022' : installPath.includes('2019') ? '2019' : undefined;
          return { msbuild: msbuildPath, vsVersion, vsPath: installPath };
        }
      }
    } catch (_) {
      // ignore
    }
  }
  return null;
}


try {
  const appDir = path.join(__dirname, '..', '..', 'release', 'app');
  const rootPkgPath = path.join(__dirname, '..', '..', 'package.json');
  const rootPkg = JSON.parse(fs.readFileSync(rootPkgPath, 'utf-8'));
  const electronVersion =
    (rootPkg.dependencies && rootPkg.dependencies.electron) ||
    (rootPkg.devDependencies && rootPkg.devDependencies.electron);

  if (!electronVersion) {
    throw new Error('Electron version not found in root package.json');
  }

  const pythonPath = findPython();
  const msbuildInfo = findMSBuild();

  if (!pythonPath) {
    console.error('[rebuild-better-sqlite3] 未找到 Python，请安装 Python3 并重试。');
    console.error('建议安装: https://www.python.org/downloads/ 并确保在 PATH 中。');
    process.exitCode = 1;
    return;
  }
  if (!msbuildInfo) {
    console.error('[rebuild-better-sqlite3] 未找到 MSBuild/VS Build Tools。');
    console.error('请安装 Visual Studio 2022 Build Tools (含 MSVC v143, Windows 10/11 SDK)。');
    console.error('下载地址: https://aka.ms/vs/17/release/vs_BuildTools.exe');
    process.exitCode = 1;
    return;
  }

  const env = {
    ...process.env,
    PYTHON: pythonPath,
    npm_config_python: pythonPath,
    GYP_MSVS_VERSION: msbuildInfo.vsVersion || '2022',
    npm_config_msvs_version: msbuildInfo.vsVersion || '2022',
  };
  if (msbuildInfo.vsPath) {
    env.GYP_MSVS_PATH = msbuildInfo.vsPath;
  }

  // 移除 node-gyp 预配置，避免使用宿主 Node 头文件干扰 Electron 重建

  const bin = path.join(
    __dirname,
    '..',
    '..',
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'electron-rebuild.cmd' : 'electron-rebuild',
  );

  const args = `-f -w better-sqlite3 --types prod,dev,optional --module-dir . -v ${electronVersion}`;

  if (fs.existsSync(bin)) {
    execSync(`${bin} ${args}`, {
      cwd: appDir,
      stdio: 'inherit',
      env,
    });
  } else {
    execSync(`pnpm exec electron-rebuild ${args}`, {
      cwd: appDir,
      stdio: 'inherit',
      env,
    });
  }
} catch (err) {
  console.error('[rebuild-better-sqlite3] failed:', err && err.message ? err.message : err);
  process.exitCode = 1;
}