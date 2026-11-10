/**
 * Filee 格式清单解析测试
 * 覆盖：列表/单格式 JSON 解析、静态降级矩阵、按源文件求 targets 交集、CLI 异常降级
 */

jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => '/tmp'), isPackaged: false },
}))
jest.mock('../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))
jest.mock('../CliManager', () => ({
  resolveFileeCliPath: jest.fn(),
}))
jest.mock('../cliProcess', () => ({
  runCliProcess: jest.fn(),
}))

import { resolveFileeCliPath } from '../CliManager'
import { runCliProcess } from '../cliProcess'
import {
  buildStaticFormats,
  listFileeFormats,
  parseFormatDetailJson,
  parseFormatsListJson,
} from '../formats'

const mockedResolveCli = resolveFileeCliPath as jest.MockedFunction<typeof resolveFileeCliPath>
const mockedRunCli = runCliProcess as jest.MockedFunction<typeof runCliProcess>

// info 构造 CLI 运行结果
function cliResult(stdout: string): { code: number; stdout: string; stderr: string } {
  return { code: 0, stdout, stderr: '' }
}

beforeEach(() => {
  jest.clearAllMocks()
})

describe('parseFormatsListJson', () => {
  it('解析格式列表并保留 writable', () => {
    const formats = parseFormatsListJson(
      JSON.stringify({
        formats: [
          { id: 'png', name: 'PNG', category: 'image', extensions: ['png'], writable: true },
          { id: 'cr2', name: 'CR2', category: 'image', extensions: ['cr2'], writable: false },
        ],
      }),
    )
    expect(formats).toHaveLength(2)
    expect(formats?.[0]).toMatchObject({ id: 'png', writable: true })
    expect(formats?.[1]).toMatchObject({ id: 'cr2', writable: false })
  })

  it('非法 JSON 返回 null', () => {
    expect(parseFormatsListJson('not-json')).toBeNull()
    expect(parseFormatsListJson('{}')).toBeNull()
  })

  it('空格式数组返回 null', () => {
    expect(parseFormatsListJson(JSON.stringify({ formats: [] }))).toBeNull()
  })
})

describe('parseFormatDetailJson', () => {
  it('解析单格式并保留 targets 与 withEngines', () => {
    const detail = parseFormatDetailJson(
      JSON.stringify({
        id: 'png',
        name: 'PNG',
        category: 'image',
        extensions: ['png'],
        writable: true,
        targets: ['jpg', 'webp'],
        withEngines: ['doc', 'odt'],
      }),
    )
    expect(detail?.targets).toEqual(['jpg', 'webp'])
    expect(detail?.withEngines).toEqual(['doc', 'odt'])
  })

  it('缺少 extensions 返回 null', () => {
    expect(parseFormatDetailJson(JSON.stringify({ id: 'png' }))).toBeNull()
  })
})

describe('buildStaticFormats', () => {
  it('静态矩阵非空且包含可写图片格式', () => {
    const formats = buildStaticFormats()
    expect(formats.length).toBeGreaterThan(0)
    const jpg = formats.find((item) => item.id === 'jpg')
    expect(jpg?.writable).toBe(true)
    const png = formats.find((item) => item.id === 'png')
    expect(png?.writable).toBe(true)
  })
})

describe('listFileeFormats', () => {
  it('CLI 未就绪时降级静态矩阵', async () => {
    mockedResolveCli.mockReturnValue(null)
    const result = await listFileeFormats()
    expect(result.source).toBe('builtin')
    expect(result.formats.length).toBeGreaterThan(0)
    expect(mockedRunCli).not.toHaveBeenCalled()
  })

  it('CLI 就绪且无源文件时返回动态清单', async () => {
    mockedResolveCli.mockReturnValue('/fake/filee-cli')
    mockedRunCli.mockResolvedValue(
      cliResult(
        JSON.stringify({
          formats: [{ id: 'png', name: 'PNG', category: 'image', extensions: ['png'], writable: true }],
        }),
      ),
    )
    const result = await listFileeFormats()
    expect(result.source).toBe('cli')
    expect(result.formats).toHaveLength(1)
    expect(result.targets).toBeUndefined()
  })

  it('传入多个源文件时求 targets 交集', async () => {
    mockedResolveCli.mockReturnValue('/fake/filee-cli')
    mockedRunCli
      .mockResolvedValueOnce(
        cliResult(
          JSON.stringify({
            formats: [
              { id: 'png', name: 'PNG', category: 'image', extensions: ['png'], writable: true },
              { id: 'jpg', name: 'JPG', category: 'image', extensions: ['jpg'], writable: true },
              { id: 'webp', name: 'WEBP', category: 'image', extensions: ['webp'], writable: true },
            ],
          }),
        ),
      )
      .mockResolvedValueOnce(cliResult(JSON.stringify({ id: 'png', extensions: ['png'], targets: ['jpg', 'webp'] })))
      .mockResolvedValueOnce(cliResult(JSON.stringify({ id: 'bmp', extensions: ['bmp'], targets: ['webp', 'png'] })))

    const result = await listFileeFormats({ sources: ['a.png', 'b.bmp'] })
    expect(result.source).toBe('cli')
    expect(result.targets).toEqual(['webp'])
  })

  it('传入多个源文件时求 withEngines 交集并排除已可用目标', async () => {
    mockedResolveCli.mockReturnValue('/fake/filee-cli')
    mockedRunCli
      .mockResolvedValueOnce(
        cliResult(
          JSON.stringify({
            formats: [
              { id: 'png', name: 'PNG', category: 'image', extensions: ['png'], writable: true },
              { id: 'jpg', name: 'JPG', category: 'image', extensions: ['jpg'], writable: true },
              { id: 'doc', name: 'DOC', category: 'document', extensions: ['doc'], writable: true },
              { id: 'odt', name: 'ODT', category: 'document', extensions: ['odt'], writable: true },
            ],
          }),
        ),
      )
      .mockResolvedValueOnce(
        cliResult(
          JSON.stringify({
            id: 'png',
            extensions: ['png'],
            targets: ['jpg'],
            withEngines: ['doc', 'odt'],
          }),
        ),
      )
      .mockResolvedValueOnce(
        cliResult(
          JSON.stringify({
            id: 'bmp',
            extensions: ['bmp'],
            targets: ['jpg'],
            withEngines: ['doc'],
          }),
        ),
      )

    const result = await listFileeFormats({ sources: ['a.png', 'b.bmp'] })
    expect(result.targets).toEqual(['jpg'])
    expect(result.withEngines).toEqual(['doc'])
  })

  it('CLI 抛错时降级静态矩阵', async () => {
    mockedResolveCli.mockReturnValue('/fake/filee-cli')
    mockedRunCli.mockRejectedValue(new Error('boom'))
    const result = await listFileeFormats()
    expect(result.source).toBe('builtin')
  })
})
