/**
 * FileeTaskManager 内容美化分流测试
 * 覆盖：直接产物落盘、美化失败回退普通转换、美化临时源失败再回退原文件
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
  getFileeSettings: jest.fn(() => ({
    pdfPreferLibreOffice: false,
    cleanEnabled: false,
    beautifyEnabled: true,
    installDir: '',
  })),
}))
jest.mock('../formatCleanService', () => ({
  resolveFormatCleanModelConfig: jest.fn(async () => null),
  createCleanTempDir: jest.fn(async () => os.tmpdir()),
  removeCleanTempDir: jest.fn(async () => undefined),
  preCleanSource: jest.fn(),
  postCleanOutput: jest.fn(),
}))
jest.mock('../formatBeautifyService', () => ({
  resolveFormatBeautifyModelConfig: jest.fn(async () => ({ modelId: 'beautify-fake' })),
  prepareBeautifiedSource: jest.fn(),
}))
jest.mock('../contentWatch', () => ({ startContentWatch: jest.fn() }))
jest.mock('../officeWatch', () => ({ startOfficePdfWatch: jest.fn() }))
jest.mock('../officePdfService', () => ({
  resolveSofficePath: jest.fn(() => null),
  runSofficePdfBatch: jest.fn(),
}))
jest.mock('../cliProcess', () => ({ runCliProcess: jest.fn() }))

import { runCliProcess } from '../cliProcess'
import { resolveFormatCleanModelConfig } from '../formatCleanService'
import { prepareBeautifiedSource } from '../formatBeautifyService'
import { getFileeTask, submitFileeConvert } from '../FileeTaskManager'
import type { FileeTask } from '../types'

const mockedCli = runCliProcess as jest.Mock
const mockedPrepare = prepareBeautifiedSource as jest.Mock
const mockedCleanResolve = resolveFormatCleanModelConfig as jest.Mock

// info 轮询等待任务进入终态
async function waitTerminal(taskId: string): Promise<FileeTask> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const task = getFileeTask(taskId)
    if (task && (task.status === 'done' || task.status === 'error' || task.status === 'cancelled')) {
      return task
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error('task timeout')
}

let tmpRoot = ''

beforeEach(() => {
  jest.clearAllMocks()
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'filee-beautify-task-'))
  mockedCleanResolve.mockResolvedValue(null)
  mockedCli.mockResolvedValue({ code: 0, stdout: '', stderr: '' })
})

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

describe('submitFileeConvert 内容美化', () => {
  it('直接产物落盘后不再调用 filee-cli', async () => {
    const source = path.join(tmpRoot, 'note.md')
    fs.writeFileSync(source, '# 标题\n正文', 'utf8')
    const tempOutput = path.join(tmpRoot, 'beautify-0.pptx')
    fs.writeFileSync(tempOutput, 'PK')
    mockedPrepare.mockResolvedValue({ applied: true, directOutput: tempOutput, slides: 3 })

    const task = await waitTerminal(submitFileeConvert({ sources: [source], target: 'pptx' }).taskId)

    expect(task.status).toBe('done')
    expect(mockedCli).not.toHaveBeenCalled()
    expect(task.results[0].output).toBe(path.join(tmpRoot, 'note.pptx'))
    expect(fs.existsSync(path.join(tmpRoot, 'note.pptx'))).toBe(true)
    expect(task.results[0].beautify).toEqual({ applied: true, slides: 3 })
  })

  it('美化未应用时回退普通转换并记录原因', async () => {
    const source = path.join(tmpRoot, 'note.md')
    const cliOutDir = path.join(os.tmpdir(), 'out')
    const output = path.join(cliOutDir, 'note.docx')
    fs.writeFileSync(source, '# 标题\n正文', 'utf8')
    mockedPrepare.mockResolvedValue({ applied: false, error: '输出缺少大纲结构' })
    mockedCli.mockImplementation(async () => {
      fs.mkdirSync(cliOutDir, { recursive: true })
      fs.writeFileSync(output, 'PK')
      return { code: 0, stdout: `ok    ${source} -> ${output}`, stderr: '' }
    })

    const task = await waitTerminal(submitFileeConvert({ sources: [source], target: 'docx' }).taskId)

    expect(task.status).toBe('done')
    expect(mockedCli).toHaveBeenCalledTimes(1)
    expect(task.results[0].beautify).toEqual({ applied: false, error: '输出缺少大纲结构' })
    expect(task.results[0].output).toBe(path.join(tmpRoot, 'note.docx'))
  })

  it('美化临时源转换失败时回退原文件转换', async () => {
    const source = path.join(tmpRoot, 'note.md')
    const beautifiedSource = path.join(tmpRoot, 'beautify-src-0.md')
    const cliOutDir = path.join(os.tmpdir(), 'out')
    const converted = path.join(cliOutDir, 'note.pdf')
    fs.writeFileSync(source, '# 标题\n正文', 'utf8')
    fs.writeFileSync(beautifiedSource, '# 美化后\n- 要点', 'utf8')
    mockedPrepare.mockResolvedValue({ applied: true, cliSource: beautifiedSource })
    let call = 0
    mockedCli.mockImplementation(async (_cli: string, args: string[]) => {
      call += 1
      if (call === 1) {
        // info 美化临时源转换失败
        expect(args).toEqual(expect.arrayContaining([beautifiedSource]))
        return { code: 1, stdout: `fail  ${beautifiedSource}: boom`, stderr: '' }
      }
      expect(args).toEqual(expect.arrayContaining([source]))
      fs.mkdirSync(cliOutDir, { recursive: true })
      fs.writeFileSync(converted, '%PDF')
      return { code: 0, stdout: `ok    ${source} -> ${converted}`, stderr: '' }
    })

    const task = await waitTerminal(submitFileeConvert({ sources: [source], target: 'pdf' }).taskId)

    expect(task.status).toBe('done')
    expect(mockedCli).toHaveBeenCalledTimes(2)
    expect(task.results[0].output).toBe(path.join(tmpRoot, 'note.pdf'))
    expect(task.results[0].beautify).toEqual({ applied: false, error: 'beautify-fallback' })
  })

  it('美化启用时不解析格式清洗模型', async () => {
    const source = path.join(tmpRoot, 'note.md')
    fs.writeFileSync(source, '# 标题\n正文', 'utf8')
    mockedPrepare.mockResolvedValue({ applied: false })

    const task = await waitTerminal(submitFileeConvert({ sources: [source], target: 'docx' }).taskId)

    expect(task.status).toBe('done')
    expect(mockedCleanResolve).not.toHaveBeenCalled()
  })
})
