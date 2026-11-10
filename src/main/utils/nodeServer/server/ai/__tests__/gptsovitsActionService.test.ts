/**
 * gptsovitsActionService.test — 服务生命周期动作分发
 * @jest-environment node
 */
const callGptSovitsServer = jest.fn()
const ensureGptSovitsServer = jest.fn()
const getGptSovitsServiceStatus = jest.fn()
const shutdownGptSovitsServer = jest.fn()

jest.mock('../../../../aiRuntime/inference/gptsovits/gptsovitsServer', () => ({
  callGptSovitsServer,
  ensureGptSovitsServer,
  getGptSovitsServiceStatus,
  shutdownGptSovitsServer,
}))

import { runGptSovitsServiceAction } from '../gptsovitsActionService'

describe('runGptSovitsServiceAction', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    ensureGptSovitsServer.mockResolvedValue(true)
  })

  it('未知动作返回 null', async () => {
    await expect(runGptSovitsServiceAction('service-unknown')).resolves.toBeNull()
  })

  it('重启前确保服务在线', async () => {
    callGptSovitsServer.mockResolvedValue({ ok: true })
    await runGptSovitsServiceAction('service-restart')
    expect(ensureGptSovitsServer).toHaveBeenCalled()
    expect(callGptSovitsServer).toHaveBeenCalledWith('/restart', { timeoutMs: 180_000 })
  })

  it('停止动作调用关闭服务', async () => {
    await expect(runGptSovitsServiceAction('service-stop')).resolves.toEqual({ service: false })
    expect(shutdownGptSovitsServer).toHaveBeenCalled()
  })
})
