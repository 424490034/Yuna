/**
 * FileeTaskManager 分流集成测试
 * 覆盖：Office→PDF 走 soffice、其它走 filee-cli、soffice 失败回退 CLI
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

jest.mock('../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))
jest.mock('../CliManager', () => ({ resolveFileeCliPath: jest.fn(() => '/fake/cli') }))
jest.mock('../taskEvents', () => ({ emitFileeTaskChange: jest.fn() }))
jest.mock('../fileeSettings', () => ({
  getFileeSettings: jest.fn(() => ({ pdfPreferLibreOffice: true, cleanEnabled: false, installDir: '' })),
}))
jest.mock('../formatCleanService', () => ({
  resolveFormatCleanModelConfig: jest.fn(async () => null),
  createCleanTempDir: jest.fn(async () => os.tmpdir()),
  removeCleanTempDir: jest.fn(async () => undefined),
  preCleanSource: jest.fn(),
  postCleanOutput: jest.fn(),
}))
jest.mock('../officeWatch', () => ({ startOfficePdfWatch: jest.fn() }))
jest.mock('../officePdfService', () => ({
  resolveSofficePath: jest.fn(() => '/fake/soffice'),
  runSofficePdfBatch: jest.fn(),
}))
jest.mock('../cliProcess', () => ({ runCliProcess: jest.fn() }))

import { runCliProcess } from '../cliProcess'
import { runSofficePdfBatch } from '../officePdfService'
import { getFileeTask, submitFileeConvert } from '../FileeTaskManager'
import type { FileeTask } from '../types'

const mockedSoffice = runSofficePdfBatch as jest.Mock
const mockedCli = runCliProcess as jest.Mock

// info 轮询等待任务进入终态
async function waitTerminal(taskId: string): Promise<FileeTask> {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    const task = getFileeTask(taskId)
    if (task && (task.status === 'done' || task.status === 'error' || task.status === 'cancelled')) {
      return task
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error('task timeout')
}

// info 让 soffice mock 在 outDir 写出真实 PDF 并返回结果
function mockSofficeSuccess(): void {
  mockedSoffice.mockImplementation(async (input: { outDir: string; sources: string[] }) => {
    const items = input.sources.map((source, index) => {
      const output = path.join(input.outDir, `${index}_${path.basename(source, path.extname(source))}.pdf`)
      fs.writeFileSync(output, 'pdf')
      return { source, output }
    })
    return { items, code: 0, stdout: '', stderr: '' }
  })
}

let tmpRoot = ''

beforeEach(() => {
  jest.clearAllMocks()
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'filee-routing-'))
  mockedCli.mockResolvedValue({ code: 0, stdout: '', stderr: '' })
})

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

describe('submitFileeConvert 分流', () => {
  it('Office→PDF 走 soffice，其余走 filee-cli', async () => {
    const docx = path.join(tmpRoot, 'a.docx')
    const hwpx = path.join(tmpRoot, 'b.hwpx')
    fs.writeFileSync(docx, 'x')
    fs.writeFileSync(hwpx, 'x')
    mockSofficeSuccess()
    mockedCli.mockResolvedValue({
      code: 0,
      stdout: `ok    ${hwpx} -> ${path.join(tmpRoot, 'b.pdf')}`,
      stderr: '',
    })

    const task = await waitTerminal(submitFileeConvert({ sources: [docx, hwpx], target: 'pdf' }).taskId)

    expect(task.status).toBe('done')
    // info soffice 只接收 Office 源
    expect(mockedSoffice).toHaveBeenCalledTimes(1)
    expect(mockedSoffice.mock.calls[0][0].sources).toEqual([docx])
    // info filee-cli 接收非 Office 源
    expect(mockedCli).toHaveBeenCalledTimes(1)
    expect(mockedCli.mock.calls[0][1]).toEqual(expect.arrayContaining([hwpx]))
    // info docx 产物落到源目录同名 pdf
    expect(fs.existsSync(path.join(tmpRoot, 'a.pdf'))).toBe(true)
    expect(task.results).toHaveLength(2)
    expect(task.results.every((item) => Boolean(item.output) && !item.error)).toBe(true)
  })

  it('soffice 失败时该文件回退 filee-cli', async () => {
    const docx = path.join(tmpRoot, 'c.docx')
    fs.writeFileSync(docx, 'x')
    mockedSoffice.mockResolvedValue({
      items: [{ source: docx, error: 'soffice 转换失败' }],
      code: 0,
      stdout: '',
      stderr: '',
    })
    mockedCli.mockResolvedValue({
      code: 0,
      stdout: `ok    ${docx} -> ${path.join(tmpRoot, 'c.pdf')}`,
      stderr: '',
    })

    const task = await waitTerminal(submitFileeConvert({ sources: [docx], target: 'pdf' }).taskId)

    expect(mockedSoffice).toHaveBeenCalledTimes(1)
    expect(mockedCli).toHaveBeenCalledTimes(1)
    expect(mockedCli.mock.calls[0][1]).toEqual(expect.arrayContaining([docx]))
    expect(task.status).toBe('done')
    expect(task.results[0].error).toBeUndefined()
  })
})
