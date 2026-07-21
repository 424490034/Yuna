import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web'

import { app } from 'electron'
import { extract } from 'tar'
import { ONNXRUNTIME_LEAVES, ONNXRUNTIME_NODE_VERSION, ONNXRUNTIME_TARBALL_SHA256 } from './localModelCatalog'

// 日志上下文
// eslint-disable-next-line no-console
const log = (msg: string, ...args: unknown[]) => console.log(`[OnnxRuntimeBinaryService] ${msg}`, ...args)

// npm 镜像源
const NPM_REGISTRIES = {
  npmjs: 'https://registry.npmjs.org',
  npmmirror: 'https://registry.npmmirror.com',
} as const

// 构造 tarball URL
function tarballUrl(registryBase: string): string {
  return `${registryBase}/onnxruntime-node/-/onnxruntime-node-${ONNXRUNTIME_NODE_VERSION}.tgz`
}

// 镜像顺序：中国区优先 npmmirror，否则 npmjs 优先
async function tarballUrlOrder(): Promise<string[]> {
  // 简单检测：通过 npm config 或环境变量判断区域
  const inChina = process.env.NPM_CONFIG_REGISTRY?.includes('npmmirror')
    || process.env.NODE_ENV === 'china'
    || Intl.DateTimeFormat().resolvedOptions().timeZone === 'Asia/Shanghai'
  const registries = inChina
    ? [NPM_REGISTRIES.npmmirror, NPM_REGISTRIES.npmjs]
    : [NPM_REGISTRIES.npmjs, NPM_REGISTRIES.npmmirror]
  return registries.map(tarballUrl)
}

// 获取 onnxruntime 二进制目录
function onnxBinaryDir(): string {
  return path.join(app.getPath('userData'), 'local-models', 'onnxruntime')
}

// 获取当前平台叶子节点
function leaf(): { binding: string; sharedLibs: string[] } | null {
  return ONNXRUNTIME_LEAVES[process.platform]?.[process.arch] ?? null
}

/**
 * OnnxRuntime 原生二进制管理服务
 * 在首次使用本地 embedding 或本地 OCR 时下载并校验 onnxruntime-node 原生二进制
 * 不是 LocalModelDownloadService 的子类：没有 LocalModelKind、没有 IPC 路由、没有设置卡片
 * 它是静默前置条件，折叠在 LocalEmbeddingDownloadService 和 LocalOcrDownloadService 的
 * performDownload()/isReady() 中。先下载的功能为其付费，第二个功能发现它已就绪。
 */
class OnnxRuntimeBinaryService {
  // 当前平台叶子节点目录
  private leafDir(): string {
    return path.join(onnxBinaryDir(), 'napi-v6', process.platform, process.arch)
  }

  // 合并并发调用者（embedding + OCR 下载同时竞争）
  private inFlight: Promise<void> | null = null

  // .node 绑定文件绝对路径
  bindingPath(): string {
    const lf = leaf()
    return path.join(this.leafDir(), lf?.binding ?? '')
  }

  // 检查当前平台二进制是否就绪
  isReady(): boolean {
    const lf = leaf()
    if (!lf) return true // 不支持的平台，返回 true 避免阻塞
    const dir = this.leafDir()
    const bindingExists = fs.existsSync(path.join(dir, lf.binding))
    const sharedLibsExist = lf.sharedLibs.every((f) => fs.existsSync(path.join(dir, f)))
    if (!bindingExists || !sharedLibsExist) {
      // eslint-disable-next-line no-console
      console.log(`[OnnxRuntimeBinaryService:DIAG] isReady check failed`, {
        dir,
        binding: { file: lf.binding, exists: bindingExists },
        sharedLibs: lf.sharedLibs.map((f) => ({ file: f, exists: fs.existsSync(path.join(dir, f)) })),
      })
    }
    return bindingExists && sharedLibsExist
  }

  // 确保二进制就绪，幂等且合并并发调用
  async ensure(signal: AbortSignal, onProgress?: (fraction: number) => void): Promise<void> {
    if (this.isReady()) return
    if (this.inFlight) return this.inFlight
    this.inFlight = this.performDownload(signal, onProgress).finally(() => {
      this.inFlight = null
    })
    return this.inFlight
  }

  // 检查是否仍被引用，若不再需要则删除
  async removeIfUnused(otherModelStillPresent: boolean): Promise<void> {
    if (otherModelStillPresent) return
    await fs.promises.rm(onnxBinaryDir(), { recursive: true, force: true })
  }

  // 执行下载流程
  private async performDownload(signal: AbortSignal, onProgress?: (fraction: number) => void): Promise<void> {
    const lf = leaf()
    if (!lf) return // 不支持的平台

    const toolchainDir = onnxBinaryDir()
    const tmpDir = path.join(toolchainDir, '.tmp')
    await fs.promises.mkdir(tmpDir, { recursive: true })
    const tarballPath = path.join(tmpDir, `onnxruntime-node-${ONNXRUNTIME_NODE_VERSION}.tgz.tmp`)
    const extractDir = path.join(tmpDir, `extract-${process.platform}-${process.arch}`)

    try {
      await this.downloadTarball(tarballPath, signal, onProgress)
      await this.verifyTarball(tarballPath)
      await this.extractLeaf(tarballPath, extractDir, lf)
      await this.installLeaf(extractDir, lf)
    } finally {
      await fs.promises.rm(tmpDir, { recursive: true, force: true })
    }
  }

  // 下载 tarball，按镜像顺序重试
  private async downloadTarball(
    dest: string,
    signal: AbortSignal,
    onProgress?: (fraction: number) => void,
  ): Promise<void> {
    const urls = await tarballUrlOrder()
    let lastError: unknown
    for (const url of urls) {
      try {
        await this.downloadTarballFrom(url, dest, signal, onProgress)
        return
      } catch (error) {
        if (signal.aborted) throw error
        lastError = error
        log('onnxruntime-node tarball mirror failed, trying next', { url, error: String(error) })
      }
    }
    throw lastError instanceof Error ? lastError : new Error('failed to download onnxruntime-node tarball')
  }

  // 从单个镜像源流式下载 tarball
  private async downloadTarballFrom(
    url: string,
    dest: string,
    signal: AbortSignal,
    onProgress?: (fraction: number) => void,
  ): Promise<void> {
    // 使用 electron 的 net.fetch 或 fallback 到 node fetch
    const response = await fetch(url, { signal })
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status} for ${url}`)

    const total = Number(response.headers.get('content-length')) || 0
    let received = 0
    const counter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        received += chunk.length
        if (total > 0) onProgress?.(received / total)
        callback(null, chunk)
      },
    })

    const webStream = response.body as unknown as NodeWebReadableStream<Uint8Array>
    await pipeline(Readable.fromWeb(webStream), counter, fs.createWriteStream(dest), { signal })
    onProgress?.(1)
  }

  // 校验 tarball sha256
  private async verifyTarball(tarballPath: string): Promise<void> {
    const hash = crypto.createHash('sha256')
    await pipeline(fs.createReadStream(tarballPath), hash)
    const digest = hash.digest('hex')
    if (digest !== ONNXRUNTIME_TARBALL_SHA256) {
      throw new Error(`onnxruntime-node tarball sha256 mismatch: expected ${ONNXRUNTIME_TARBALL_SHA256}, got ${digest}`)
    }
  }

  // 提取当前平台叶子节点的绑定 + 共享库
  private async extractLeaf(
    tarballPath: string,
    extractDir: string,
    lf: { binding: string; sharedLibs: string[] },
  ): Promise<void> {
    await fs.promises.mkdir(extractDir, { recursive: true })
    const wanted = new Set([lf.binding, ...lf.sharedLibs])
    const leafPrefix = `package/bin/napi-v6/${process.platform}/${process.arch}/`
    await extract({
      file: tarballPath,
      cwd: extractDir,
      strip: 5,
      filter: (entryPath) => entryPath.startsWith(leafPrefix) && wanted.has(path.basename(entryPath)),
    })
    for (const file of wanted) {
      if (!fs.existsSync(path.join(extractDir, file))) {
        throw new Error(`onnxruntime-node tarball is missing expected file: ${leafPrefix}${file}`)
      }
    }
  }

  // 原子移动到最终目录
  private async installLeaf(
    extractDir: string,
    lf: { binding: string; sharedLibs: string[] },
  ): Promise<void> {
    const dir = this.leafDir()
    await fs.promises.mkdir(dir, { recursive: true })
    for (const file of [lf.binding, ...lf.sharedLibs]) {
      await fs.promises.rename(path.join(extractDir, file), path.join(dir, file))
    }
    log('onnxruntime-node native binary installed', { dir })
  }
}

export const onnxRuntimeBinaryService = new OnnxRuntimeBinaryService()