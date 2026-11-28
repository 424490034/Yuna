// info Filee 引擎组件解包与安装
// info 复现 Filee 的目录布局、程序校验与 .filee-component 标记

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import type { FileeEngineComponent } from './engineCatalog'
import { extractArchive, extractConda, extractNsis } from './engineArchive'
import { extractDmg } from './engineDmg'

/** 各引擎必需程序 */
const PROGRAM_NAMES: Record<string, string[]> = {
  libreoffice: [process.platform === 'win32' ? 'soffice.exe' : 'soffice'],
  pandoc: [process.platform === 'win32' ? 'pandoc.exe' : 'pandoc'],
  ghostscript: [process.platform === 'win32' ? 'gswin64c.exe' : 'gs'],
  ffmpeg: process.platform === 'win32' ? ['ffmpeg.exe', 'ffprobe.exe'] : ['ffmpeg', 'ffprobe'],
  calibre: [process.platform === 'win32' ? 'ebook-convert.exe' : 'ebook-convert'],
  rhwp: [process.platform === 'win32' ? 'rhwp.exe' : 'rhwp'],
  '7zip': [process.platform === 'win32' ? '7z.exe' : '7zz'],
  tesseract: [process.platform === 'win32' ? 'tesseract.exe' : 'tesseract'],
  whisper: [process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli'],
}

/** 冻结组件删除的 LibreOffice 目录 */
const LIBREOFFICE_TRIM = ['help', 'readmes', path.join('share', 'gallery')]

/**
 * 查找包含全部必需程序的目录
 * @param id 组件标识
 * @param root 根目录
 * @returns 程序目录或 null
 */
export function findProgramFolder(id: string, root: string): string | null {
  const programs = PROGRAM_NAMES[id]
  if (!programs) return root
  const candidates = [
    root,
    path.join(root, 'bin'),
    path.join(root, 'program'),
    path.join(root, 'Contents', 'MacOS'),
    path.join(root, 'LibreOffice.app', 'Contents', 'MacOS'),
    path.join(root, 'calibre.app', 'Contents', 'MacOS'),
  ]
  return candidates.find((folder) => programs.every((name) => fs.existsSync(path.join(folder, name)))) ?? null
}

/** 校验必需的导出程序存在 */
function assertPrograms(id: string, root: string): void {
  const folder = findProgramFolder(id, root)
  if (!folder) throw new Error(`${id} 缺少必需的可执行程序`)
  if (process.platform === 'win32' || !PROGRAM_NAMES[id]) return
  for (const name of PROGRAM_NAMES[id]) {
    const file = path.join(folder, name)
    fs.chmodSync(file, fs.statSync(file).mode | 0o111)
  }
}

/** 单层根目录自动下钻 */
function singleRoot(folder: string): string {
  const entries = fs.readdirSync(folder)
  if (entries.length !== 1) return folder
  const only = path.join(folder, entries[0])
  return fs.statSync(only).isDirectory() ? only : folder
}

/** 将临时目录替换为引擎目录 */
function replaceFolder(id: string, source: string, root: string, cache: Map<string, FileeEngineComponent>): void {
  const component = cache.get(id)
  const mustFindPrograms = component ? ['msi', 'conda', 'nsis'].includes(component.kind) : false
  if (mustFindPrograms) assertPrograms(id, source)
  const target = path.join(root, id)
  fs.rmSync(target, { recursive: true, force: true })
  fs.renameSync(source, target)
}

/** 删除 LibreOffice 无用文件 */
function trimLibreOffice(root: string): void {
  for (const rel of LIBREOFFICE_TRIM) {
    fs.rmSync(path.join(root, rel), { recursive: true, force: true })
  }
  for (const name of fs.readdirSync(root)) {
    if (name.endsWith('.msi')) fs.rmSync(path.join(root, name), { force: true })
  }
  const extensions = path.join(root, 'share', 'extensions')
  if (!fs.existsSync(extensions)) return
  for (const name of fs.readdirSync(extensions)) {
    if (name.startsWith('dict-') && name !== 'dict-en' && name !== 'dict-ko') {
      fs.rmSync(path.join(extensions, name), { recursive: true, force: true })
    }
  }
}

/** 删除 Tesseract 无用文件 */
function trimTesseract(root: string): void {
  for (const rel of ['$PLUGINSDIR', 'tessdata']) {
    fs.rmSync(path.join(root, rel), { recursive: true, force: true })
  }
  for (const name of fs.readdirSync(root)) {
    if (!/\.exe$/i.test(name) && !/\.html$/i.test(name)) continue
    if (name.toLowerCase() !== 'tesseract.exe') fs.rmSync(path.join(root, name), { force: true })
  }
}

/** 运行 msiexec 管理安装 */
function unpackMsi(component: FileeEngineComponent, file: string, target: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32') {
      reject(new Error(`${component.id} 仅支持 Windows 安装包`))
      return
    }
    const log = path.join(target, 'msiexec.log')
    const child = spawn('msiexec.exe', ['/a', file, '/qn', `/l*v`, log, `TARGETDIR=${target}`], {
      windowsHide: true,
    })
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('转换引擎安装超时'))
    }, 15 * 60_000)
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error(`${component.id} 安装失败（msiexec 退出码 ${code ?? -1}）`))
    })
  })
}

/** 查找 MSI 安装后的程序目录 */
function msiProgramFolder(id: string, staging: string): string | null {
  const find = (name: string): string | null => {
    const stack = [staging]
    while (stack.length > 0) {
      const current = stack.pop() as string
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const full = path.join(current, entry.name)
        if (entry.isDirectory()) stack.push(full)
        else if (entry.name.toLowerCase() === name) return full
      }
    }
    return null
  }
  if (id === 'calibre') {
    const found = find('ebook-convert.exe')
    return found ? path.dirname(found) : null
  }
  const found = find('soffice.exe')
  return found ? path.dirname(path.dirname(found)) : null
}

/**
 * 解包单个组件并写入标记
 * @param component 组件
 * @param file 已下载文件
 * @param root 引擎根目录
 * @param cache 组件表
 * @param signal 取消信号
 */
export async function unpackComponent(
  component: FileeEngineComponent,
  file: string,
  root: string,
  cache: Map<string, FileeEngineComponent>,
  signal: AbortSignal,
): Promise<void> {
  const staging = path.join(root, `~tmp-${Math.random().toString(16).slice(2, 10)}`)
  try {
    switch (component.kind) {
      case 'zip':
      case 'tar.gz':
      case 'tar.xz':
        await extractArchive(file, staging)
        assertPrograms(component.id, singleRoot(staging))
        replaceFolder(component.id, singleRoot(staging), root, cache)
        break
      case 'dmg':
        await extractDmg(component.id, file, staging)
        assertPrograms(component.id, staging)
        replaceFolder(component.id, staging, root, cache)
        break
      case 'conda':
        await extractConda(file, staging)
        replaceFolder(component.id, staging, root, cache)
        break
      case 'nsis':
        await extractNsis(file, staging)
        trimTesseract(staging)
        replaceFolder(component.id, staging, root, cache)
        break
      case 'msi': {
        await fs.promises.mkdir(staging, { recursive: true })
        await unpackMsi(component, file, staging)
        const program = msiProgramFolder(component.id, staging)
        if (!program) throw new Error(`${component.id} 安装包缺少程序文件`)
        if (component.id === 'libreoffice') trimLibreOffice(program)
        replaceFolder(component.id, program, root, cache)
        break
      }
      case 'oxt': {
        await extractArchive(file, staging)
        const target = path.join(root, 'libreoffice', 'share', 'extensions', component.id === 'h2orestart' ? 'H2Orestart' : component.id)
        fs.rmSync(target, { recursive: true, force: true })
        fs.renameSync(staging, target)
        break
      }
      case 'traineddata':
        await fs.promises.mkdir(staging, { recursive: true })
        fs.copyFileSync(file, path.join(staging, `${component.id}.traineddata`))
        replaceFolder(component.id, staging, root, cache)
        break
      case 'bin':
      case 'model':
        await fs.promises.mkdir(staging, { recursive: true })
        fs.copyFileSync(file, path.join(staging, path.basename(new URL(component.url).pathname)))
        replaceFolder(component.id, staging, root, cache)
        break
      default:
        throw new Error(`不支持的转换引擎包类型：${component.kind}`)
    }
    if (signal.aborted) throw new Error('download cancelled')
    const markerDir = component.kind === 'oxt'
      ? path.join(root, 'libreoffice', 'share', 'extensions', component.id === 'h2orestart' ? 'H2Orestart' : component.id)
      : path.join(root, component.id)
    fs.writeFileSync(path.join(markerDir, '.filee-component'), component.sha256)
  } finally {
    fs.rmSync(staging, { recursive: true, force: true })
  }
}

/**
 * 将 vcruntime DLL 复制到同包的 conda 组件目录
 * @param packageId 包标识
 * @param root 引擎根目录
 * @param cache 组件表
 */
export function copyVcRuntime(root: string, cache: Map<string, FileeEngineComponent>): void {
  const runtimeDir = path.join(root, 'vcruntime')
  if (!fs.existsSync(runtimeDir)) return
  const dlls = fs.readdirSync(runtimeDir).filter((name) => name.endsWith('.dll'))
  for (const [id, component] of cache) {
    if (id === 'vcruntime' || component.kind !== 'conda') continue
    const target = path.join(root, id)
    if (!fs.existsSync(target)) continue
    for (const dll of dlls) fs.copyFileSync(path.join(runtimeDir, dll), path.join(target, dll))
  }
}
