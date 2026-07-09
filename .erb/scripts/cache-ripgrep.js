// info fs 模块命名空间对象
let fsModule;

// info https 模块命名空间对象
let httpsModule;

// info os 模块命名空间对象
let osModule;

// info path 模块命名空间对象
let pathModule;

// info URL 构造函数
let URLConstructor;

// info 初始化脚本依赖，避免使用 require 以适配 ESLint 规则
async function initNodeDeps() {
  fsModule = await import('node:fs');
  httpsModule = await import('node:https');
  osModule = await import('node:os');
  pathModule = await import('node:path');
  const urlModule = await import('node:url');
  URLConstructor = urlModule.URL;
}

// info 获取仓库根目录
function getProjectRoot() {
  if (!pathModule) {
    throw new Error('依赖未初始化: path');
  }
  return pathModule.resolve(__dirname, '../..');
}

// info 读取根目录 package.json 并解析
function readRootPackageJson() {
  if (!fsModule || !pathModule) {
    throw new Error('依赖未初始化: fs/path');
  }
  const pkgPath = pathModule.join(getProjectRoot(), 'package.json');
  const raw = fsModule.readFileSync(pkgPath, 'utf-8');
  return JSON.parse(raw);
}

// info 确保目录存在，不存在则递归创建
function ensureDir(dirPath) {
  if (!fsModule) {
    throw new Error('依赖未初始化: fs');
  }
  fsModule.mkdirSync(dirPath, { recursive: true });
}

// info 下载远程资源到本地文件（支持 30x 重定向，使用临时文件保证原子替换）
function downloadToFile(urlStr, destPath) {
  return new Promise((resolve, reject) => {
    if (!fsModule || !httpsModule || !URLConstructor) {
      reject(new Error('依赖未初始化: fs/https/url'));
      return;
    }

    const urlObj = new URLConstructor(urlStr);
    const req = httpsModule.request(
      {
        method: 'GET',
        protocol: urlObj.protocol,
        hostname: urlObj.hostname,
        port: urlObj.port,
        path: urlObj.pathname + urlObj.search,
        headers: {
          'user-agent': 'yuan-platform',
        },
      },
      (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location
        ) {
          res.resume();
          downloadToFile(res.headers.location, destPath).then(resolve, reject);
          return;
        }

        if (res.statusCode !== 200) {
          res.resume();
          reject(
            new Error(`下载失败: ${urlStr} (status: ${String(res.statusCode)})`),
          );
          return;
        }

        const tmpPath = `${destPath}.tmp`;
        const out = fsModule.createWriteStream(tmpPath);
        res.pipe(out);

        out.on('finish', () => {
          out.close(() => {
            try {
              fsModule.renameSync(tmpPath, destPath);
              resolve();
            } catch (err) {
              reject(err);
            }
          });
        });

        out.on('error', (err) => {
          try {
            fsModule.unlinkSync(tmpPath);
          } catch (e) {
            void e;
          }
          reject(err);
        });
      },
    );

    req.on('error', reject);
    req.end();
  });
}

// info 根据当前平台与架构，计算 ripgrep 预编译包的 target 名称
function getRipgrepTarget() {
  if (!osModule) {
    throw new Error('依赖未初始化: os');
  }

  const arch = process.env.npm_config_arch || osModule.arch();
  const platform = osModule.platform();

  if (platform === 'darwin') {
    return arch === 'arm64' ? 'aarch64-apple-darwin' : 'x86_64-apple-darwin';
  }

  if (platform === 'win32') {
    return arch === 'x64'
      ? 'x86_64-pc-windows-msvc'
      : arch === 'arm64'
        ? 'aarch64-pc-windows-msvc'
        : 'i686-pc-windows-msvc';
  }

  if (platform === 'linux') {
    return arch === 'x64'
      ? 'x86_64-unknown-linux-musl'
      : arch === 'arm'
        ? 'arm-unknown-linux-gnueabihf'
        : arch === 'armv7l'
          ? 'arm-unknown-linux-gnueabihf'
          : arch === 'arm64'
            ? 'aarch64-unknown-linux-musl'
            : arch === 'ppc64'
              ? 'powerpc64le-unknown-linux-gnu'
              : arch === 'riscv64'
                ? 'riscv64gc-unknown-linux-gnu'
                : arch === 's390x'
                  ? 's390x-unknown-linux-gnu'
                  : 'i686-unknown-linux-musl';
  }

  throw new Error(`不支持的平台: ${platform}`);
}

// info 根据 target 选择对应 ripgrep-prebuilt 的 tag（少数 Linux 架构需要 multi-arch 版本）
function getRipgrepTagByTarget(target) {
  const VERSION = 'v15.0.0';
  const MULTI_ARCH_LINUX_VERSION = 'v13.0.0-4';

  if (
    target === 'arm-unknown-linux-gnueabihf' ||
    target === 'powerpc64le-unknown-linux-gnu' ||
    target === 's390x-unknown-linux-gnu'
  ) {
    return MULTI_ARCH_LINUX_VERSION;
  }
  return VERSION;
}

// info 预下载 ripgrep-prebuilt release 资源到本机临时目录，降低安装阶段 GitHub API 访问压力
async function main() {
  try {
    await initNodeDeps();

    const pkg = readRootPackageJson();
    const declared = pkg?.dependencies?.['@vscode/ripgrep'];
    if (typeof declared !== 'string' || declared.length === 0) return;

    const packageVersion = declared.replace(/^[^0-9]*/, '');
    if (!osModule || !pathModule || !fsModule) {
      return;
    }

    const tmpDir = pathModule.join(
      osModule.tmpdir(),
      `vscode-ripgrep-cache-${packageVersion}`,
    );
    ensureDir(tmpDir);

    const target = getRipgrepTarget();
    const tag = getRipgrepTagByTarget(target);
    const extension = osModule.platform() === 'win32' ? '.zip' : '.tar.gz';
    const assetName = `ripgrep-${tag}-${target}${extension}`;
    const assetPath = pathModule.join(tmpDir, assetName);

    if (fsModule.existsSync(assetPath) && fsModule.statSync(assetPath).size > 0) {
      return;
    }

    const downloadUrl = `https://github.com/microsoft/ripgrep-prebuilt/releases/download/${tag}/${assetName}`;
    await downloadToFile(downloadUrl, assetPath);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`[cache-ripgrep] ${message}\n`);
  }
}

main();
