// info Office 文档 → PDF 走 LibreOffice 的源格式集合与判定
// info 说明：hwp/hwpx 依赖 LibreOffice 韩文扩展，保持 Filee 原路径，不纳入此处

// info Word 类文档扩展名（含 OOXML/OpenDocument/RTF/WPS）
const WORD_EXTENSIONS = [
  'doc',
  'docx',
  'docm',
  'dot',
  'dotx',
  'dotm',
  'odt',
  'ott',
  'rtf',
  'wps',
  'wpt',
] as const

// info 演示文稿类扩展名
const PRESENTATION_EXTENSIONS = [
  'ppt',
  'pptx',
  'pptm',
  'pps',
  'ppsx',
  'ppsm',
  'pot',
  'potx',
  'potm',
  'odp',
  'otp',
] as const

// info 电子表格类扩展名
const SPREADSHEET_EXTENSIONS = [
  'xls',
  'xlsx',
  'xlsm',
  'xlsb',
  'xlt',
  'xltx',
  'xltm',
  'ods',
  'ots',
] as const

// info Office 文档源格式全集（Word + 演示文稿 + 电子表格）
export const OFFICE_PDF_SOURCE_EXTENSIONS: ReadonlySet<string> = new Set<string>([
  ...WORD_EXTENSIONS,
  ...PRESENTATION_EXTENSIONS,
  ...SPREADSHEET_EXTENSIONS,
])

// info 取扩展名（去点转小写；无扩展返回空串）
export function normalizeSourceExt(sourcePath: string): string {
  const base = sourcePath.split(/[\\/]/).pop() ?? ''
  const dot = base.lastIndexOf('.')
  if (dot < 0 || dot === base.length - 1) return ''
  return base.slice(dot + 1).toLowerCase()
}

// info 判断源文件是否属于 Office 文档（可交 LibreOffice 转 PDF）
export function isOfficePdfSource(sourcePath: string): boolean {
  return OFFICE_PDF_SOURCE_EXTENSIONS.has(normalizeSourceExt(sourcePath))
}

// info 判断本次转换是否为「Office 文档 → PDF」（目标格式大小写不敏感）
export function shouldUseLibreOfficeForPdf(input: {
  sourcePath: string
  target: string
}): boolean {
  const target = input.target.trim().toLowerCase()
  return target === 'pdf' && isOfficePdfSource(input.sourcePath)
}

// info 把源按下标分流为「走 LibreOffice」与「走 filee-cli」两组（enabled=false 时全部走 CLI）
export function partitionOfficePdfSources(input: {
  sources: string[]
  target: string
  enabled: boolean
}): { officeIndices: number[]; otherIndices: number[] } {
  const officeIndices: number[] = []
  const otherIndices: number[] = []
  for (let index = 0; index < input.sources.length; index += 1) {
    const hit =
      input.enabled &&
      shouldUseLibreOfficeForPdf({ sourcePath: input.sources[index], target: input.target })
    if (hit) officeIndices.push(index)
    else otherIndices.push(index)
  }
  return { officeIndices, otherIndices }
}
