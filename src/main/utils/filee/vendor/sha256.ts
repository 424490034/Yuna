// info Filee SHA-256 校验工具
// info 解析官方 SHA256SUMS.txt 并校验下载包完整性
// info 纯函数文件，便于 jest 覆盖

import crypto from 'node:crypto'
import fs from 'node:fs'

// info 计算文件 SHA-256（流式，避免大文件读入内存）
export function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    const stream = fs.createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

// info 解析 SHA256SUMS.txt 内容为 { 文件名: 哈希 } 映射
export function parseSha256Sums(content: string): Record<string, string> {
  const map: Record<string, string> = {}
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    // info 格式：<hash>  <filename>（两空格分隔）
    const match = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(trimmed)
    if (match) map[match[2].trim()] = match[1].toLowerCase()
  }
  return map
}

// info 校验文件哈希是否匹配期望值
export async function verifyFileSha256(filePath: string, expected: string): Promise<boolean> {
  const actual = await sha256File(filePath)
  return actual.toLowerCase() === expected.toLowerCase()
}
