// info filee-cli 命令行参数构建（适配层）
// info 接口实测口径（v2.3.0 实机验证）：
// info   convert <files...> --to <format> | --preset <id>，退出码 0 成功 / 1 部分失败 / 2 参数错 / 3 无可转换
// info   stdout 行格式：`ok    <源> -> <输出>` / `fail  <源>: <原因>`，末行 `Converted N of M file(s).`

// info 构建 convert / watch 参数列表（--to 目标格式语义）
export function buildConvertArgs(input: {
  sources: string[]
  target: string
  outputDir?: string
  quality?: number
  extraArgs?: string[]
  watch?: boolean
}): string[] {
  const args: string[] = [input.watch ? 'watch' : 'convert', ...input.sources]
  args.push('--to', input.target)
  if (input.quality !== undefined) args.push('--quality', String(input.quality))
  if (input.outputDir) args.push('-o', input.outputDir)
  if (input.extraArgs) args.push(...input.extraArgs)
  return args
}

// info 构建 --preset 参数列表（预设语义：合并/拆分/压缩/打包/解压等）
export function buildPresetArgs(input: {
  sources: string[]
  preset: string
  outputDir?: string
  extraArgs?: string[]
}): string[] {
  const args: string[] = ['convert', ...input.sources, '--preset', input.preset]
  if (input.outputDir) args.push('-o', input.outputDir)
  if (input.extraArgs) args.push(...input.extraArgs)
  return args
}

// info PDF 合并预设（多 PDF 按传入顺序合并为一份）
export function buildPdfMergeArgs(sources: string[], outputDir?: string): string[] {
  return buildPresetArgs({ sources, preset: 'merge-pdf', outputDir })
}

// info PDF 拆分预设（按页拆分为多份）
export function buildPdfSplitArgs(source: string, _preset?: string, outputDir?: string): string[] {
  void _preset
  return buildPresetArgs({ sources: [source], preset: 'pdf-split', outputDir })
}

// info PDF 压缩预设
export function buildPdfCompressArgs(source: string, _preset?: string, outputDir?: string): string[] {
  void _preset
  return buildPresetArgs({ sources: [source], preset: 'compress-pdf', outputDir })
}

// info 解压预设（extract 语义经预设承载，CLI 无 --to extract 格式）
export function buildExtractArchiveArgs(source: string, outputDir?: string): string[] {
  return buildPresetArgs({ sources: [source], preset: 'extract', outputDir })
}

// info 打包 zip 预设（多文件合并为一个 zip）
export function buildCreateArchiveArgs(sources: string[], outputDir?: string): string[] {
  return buildPresetArgs({ sources, preset: 'zip-all', outputDir })
}

// info formats 动态清单参数（CLI 原生支持，输出 JSON；可带格式 id 查询单格式目标）
export function buildFormatsArgs(format?: string): string[] {
  return format ? ['formats', format, '--json'] : ['formats', '--json']
}

// info presets 动态清单参数（CLI 原生支持，输出 JSON）
export function buildPresetsArgs(): string[] {
  return ['presets', '--json']
}

// info 引擎清单参数（CLI 原生支持，输出 JSON）
export function buildEnginesArgs(): string[] {
  return ['engines', '--json']
}

// info 引擎安装参数（进度走 stderr 逐行 JSON）
export function buildEngineInstallArgs(engineId: string): string[] {
  return ['engines', 'install', engineId, '--json']
}

// info 引擎移除参数
export function buildEngineRemoveArgs(engineId: string): string[] {
  return ['engines', 'remove', engineId, '--json']
}
