/**
 * officeFormats 单测
 * 覆盖：扩展名归一化、Office 源判定、Office→PDF 分流判定
 */

import {
  isOfficePdfSource,
  normalizeSourceExt,
  partitionOfficePdfSources,
  shouldUseLibreOfficeForPdf,
} from '../officeFormats'

describe('normalizeSourceExt', () => {
  it('取小写扩展名且不含点', () => {
    expect(normalizeSourceExt('D:/a/b/report.DOCX')).toBe('docx')
  })

  it('反斜杠路径同样可解析', () => {
    expect(normalizeSourceExt('C:\\x\\y\\sheet.XlsX')).toBe('xlsx')
  })

  it('无扩展名返回空串', () => {
    expect(normalizeSourceExt('D:/a/b/noext')).toBe('')
  })

  it('以点结尾返回空串', () => {
    expect(normalizeSourceExt('D:/a/b/trailing.')).toBe('')
  })
})

describe('isOfficePdfSource', () => {
  it('识别 Word 类', () => {
    for (const ext of ['doc', 'docx', 'odt', 'rtf', 'wps', 'docm', 'dotx']) {
      expect(isOfficePdfSource(`file.${ext}`)).toBe(true)
    }
  })

  it('识别演示文稿类', () => {
    for (const ext of ['ppt', 'pptx', 'pptm', 'ppsx', 'odp']) {
      expect(isOfficePdfSource(`file.${ext}`)).toBe(true)
    }
  })

  it('识别电子表格类', () => {
    for (const ext of ['xls', 'xlsx', 'xlsm', 'xlsb', 'ods']) {
      expect(isOfficePdfSource(`file.${ext}`)).toBe(true)
    }
  })

  it('非 Office 格式返回 false（含 hwp/hwpx/txt/csv/图片）', () => {
    for (const ext of ['hwp', 'hwpx', 'txt', 'csv', 'png', 'pdf', 'md']) {
      expect(isOfficePdfSource(`file.${ext}`)).toBe(false)
    }
  })
})

describe('shouldUseLibreOfficeForPdf', () => {
  it('Office 源 + pdf 目标命中', () => {
    expect(shouldUseLibreOfficeForPdf({ sourcePath: 'a/b.docx', target: 'pdf' })).toBe(true)
  })

  it('目标大小写不敏感', () => {
    expect(shouldUseLibreOfficeForPdf({ sourcePath: 'a/b.docx', target: 'PDF' })).toBe(true)
  })

  it('非 pdf 目标不命中', () => {
    expect(shouldUseLibreOfficeForPdf({ sourcePath: 'a/b.docx', target: 'hwpx' })).toBe(false)
  })

  it('非 Office 源不命中', () => {
    expect(shouldUseLibreOfficeForPdf({ sourcePath: 'a/b.hwpx', target: 'pdf' })).toBe(false)
  })
})

describe('partitionOfficePdfSources', () => {
  it('启用时拆分 Office 与非 Office 下标', () => {
    const result = partitionOfficePdfSources({
      sources: ['a.docx', 'b.hwpx', 'c.xlsx'],
      target: 'pdf',
      enabled: true,
    })
    expect(result.officeIndices).toEqual([0, 2])
    expect(result.otherIndices).toEqual([1])
  })

  it('目标非 pdf 时全部走 CLI', () => {
    const result = partitionOfficePdfSources({
      sources: ['a.docx', 'b.xlsx'],
      target: 'hwpx',
      enabled: true,
    })
    expect(result.officeIndices).toEqual([])
    expect(result.otherIndices).toEqual([0, 1])
  })

  it('禁用时全部走 CLI', () => {
    const result = partitionOfficePdfSources({
      sources: ['a.docx', 'b.xlsx'],
      target: 'pdf',
      enabled: false,
    })
    expect(result.officeIndices).toEqual([])
    expect(result.otherIndices).toEqual([0, 1])
  })
})
