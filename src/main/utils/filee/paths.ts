// info Filee 运行时路径解析
// info 默认根目录基于 app.getPath('userData')，支持用户在设置中自定义运行时安装目录
// info 目录结构：
// info   <根目录>/
// info     ├── app/          ← Portable 包解压目录（含 filee-cli 与内置引擎）
// info     ├── downloads/    ← 发布包临时下载目录
// info     └── .version      ← 已安装版本标记

import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { app } from 'electron'

import { FILEE_VERSION, FILEE_ASSET_NAMES } from './types'
import { getFileeSettings } from './fileeSettings'

// info 默认运行时根目录（未自定义时使用）
export function getFileeDefaultRootDir(): string {
  return path.join(app.getPath('userData'), 'filee')
}

// info 运行时根目录（自定义安装目录优先，缺省 {userData}/filee）
export function getFileeRootDir(): string {
  const installDir = getFileeSettings().installDir
  return installDir || getFileeDefaultRootDir()
}

// info Portable 包解压目录（filee-cli 所在目录）
export function getFileeAppDir(): string {
  return path.join(getFileeRootDir(), 'app')
}

// info 发布包临时下载目录
export function getFileeDownloadsDir(): string {
  return path.join(getFileeRootDir(), 'downloads')
}

// info 版本标记文件路径
export function getFileeVersionFile(): string {
  return path.join(getFileeRootDir(), '.version')
}

// info 引擎目录（由 Filee 内核统一管理，固定于系统数据目录，不随运行时目录变化）
export function getFileeEngineDir(): string {
  const override = process.env.FILEE_DATA_DIR?.trim();
  if (override) return path.join(override, 'engines');
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local')
    return path.join(localAppData, 'Filee', 'engines')
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'Filee', 'engines')
  }
  const dataHome = process.env.XDG_DATA_HOME ?? path.join(os.homedir(), '.local', 'share')
  return path.join(dataHome, 'Filee', 'engines')
}

// info 配置文件目录（settings/presets 等，由 Filee 内核管理）
export function getFileeConfigDir(): string {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming')
    return path.join(appData, 'Filee')
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'Filee')
  }
  const configHome = process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), '.config')
  return path.join(configHome, 'Filee')
}

// info 内置 CLI 路径：打包取 extraResources 落位，开发回退仓库 resources/filee
// info 打包落位：{resourcesPath}/filee/<platform-dir>/<arch>/filee-cli
// info 开发落位：{appPath}/resources/filee/<platform-dir>/<arch>/filee-cli（install:all 预下载产物）
export function fileeBundledCliPath(): string | null {
  const platformDir = process.platform === 'win32' ? 'win32' : process.platform === 'darwin' ? 'darwin' : 'linux'
  const archDir = process.arch === 'arm64' ? 'arm64' : 'x64'
  const cliName = process.platform === 'win32' ? 'filee-cli.exe' : 'filee-cli'
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'filee', platformDir, archDir, cliName)
  }
  // info 开发模式无 resourcesPath：探测仓库内置产物，存在才返回，避免误报就绪
  const candidate = path.join(
    typeof app.getAppPath === 'function' ? app.getAppPath() : process.cwd(),
    'resources',
    'filee',
    platformDir,
    archDir,
    cliName,
  )
  return fs.existsSync(candidate) ? candidate : null
}

// info 平台标识映射（发布资产命名口径）
// info 缺省 arm64（Apple Silicon / Windows on ARM），其余映射 x64
export function fileePlatform(): { platform: 'win' | 'osx' | 'linux'; arch: 'x64' | 'arm64' } {
  const platform = process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'osx' : 'linux'
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64'
  return { platform, arch }
}

// info 发布资产文件名（当前平台，从资产名表取值保证与官方 Releases 命名一致）
export function fileeAssetName(): string {
  const { platform, arch } = fileePlatform()
  const asset = FILEE_ASSET_NAMES[platform]?.[arch]
  if (!asset) throw new Error(`No Filee release asset for ${platform}/${arch}`)
  return asset
}

// info filee-cli 可执行文件名（win 为 filee-cli.exe，其余为 filee-cli）
function fileeCliFileName(): string {
  return process.platform === 'win32' ? 'filee-cli.exe' : 'filee-cli'
}

// info filee-cli 可执行文件路径
export function fileeCliPath(): string {
  return path.join(getFileeAppDir(), fileeCliFileName())
}

// info CLI 是否就绪（可执行文件存在且版本标记匹配）
export function isFileeCliReady(): boolean {
  if (!fs.existsSync(fileeCliPath())) return false
  try {
    return fs.readFileSync(getFileeVersionFile(), 'utf-8').trim() === FILEE_VERSION
  } catch {
    return false
  }
}

// info 写入版本标记
export function writeFileeVersionMarker(): void {
  fs.mkdirSync(getFileeRootDir(), { recursive: true })
  fs.writeFileSync(getFileeVersionFile(), FILEE_VERSION, 'utf-8')
}

// info 清理 Filee 运行时产物（删除重装用）
// info 仅删除 app/downloads/.version 已知产物，绝不递归删除用户选定的根目录本身
export function removeFileeRuntime(): void {
  const root = getFileeRootDir()
  for (const name of ['app', 'downloads', '.version']) {
    fs.rmSync(path.join(root, name), { recursive: true, force: true })
  }
}

// info 构建下载候选 URL 列表（官方源优先 + ghproxy 类镜像回退，可通过环境变量注入自定义镜像）
export function fileeDownloadUrls(asset: string): string[] {
  const official = `https://github.com/KnifeLemon/Filee/releases/download/v${FILEE_VERSION}/${asset}`
  const candidates = [official]
  // info 用户自定义镜像（YUNA_FILEE_MIRROR，如 https://ghproxy.example.com/）
  const mirror = process.env.YUNA_FILEE_MIRROR
  if (mirror && /^https?:\/\//.test(mirror)) {
    candidates.push(`${mirror.replace(/\/$/, '')}/${official}`)
  }
  // info 内置公共镜像回退（国内直连 GitHub Releases 实测易超时）
  candidates.push(`https://ghproxy.net/${official}`, `https://gh-proxy.com/${official}`)
  return candidates
}

// info 检测用户已安装的 Filee（两者兼容策略中的检测分支）
// info 依次探测：PATH 中的 filee 命令、Windows 注册表、常见安装路径
export function detectUserInstalledFilee(): string | null {
  // info 1) PATH 探测（Setup 安装时可将 filee.cmd 加入 PATH）
  const pathDirs = (process.env.PATH ?? '').split(path.delimiter)
  const cliNames = process.platform === 'win32' ? ['filee.exe', 'filee-cli.exe', 'filee.cmd'] : ['filee', 'filee-cli']
  for (const dir of pathDirs) {
    if (!dir) continue
    for (const name of cliNames) {
      const candidate = path.join(dir, name)
      if (fs.existsSync(candidate)) return candidate
    }
  }
  // info 2) 常见安装路径探测
  const commonPaths: string[] = []
  if (process.platform === 'win32') {
    const programFiles = process.env['ProgramFiles'] ?? 'C:\\Program Files'
    const localAppData = process.env['LOCALAPPDATA'] ?? path.join(os.homedir(), 'AppData', 'Local')
    commonPaths.push(path.join(programFiles, 'Filee', 'filee-cli.exe'))
    commonPaths.push(path.join(localAppData, 'Programs', 'Filee', 'filee-cli.exe'))
  } else if (process.platform === 'darwin') {
    commonPaths.push('/Applications/Filee.app/Contents/MacOS/filee-cli')
    commonPaths.push(path.join(os.homedir(), 'Applications', 'Filee.app/Contents/MacOS/filee-cli'))
  } else {
    commonPaths.push(path.join(os.homedir(), '.local', 'share', 'Filee', 'filee-cli'))
    commonPaths.push('/opt/Filee/filee-cli')
  }
  for (const candidate of commonPaths) {
    if (fs.existsSync(candidate)) return candidate
  }
  return null
}
