// info 转换内核面板操作集合
// info 集中处理确认弹窗、目录选择、转换/监听提交与反馈提示

import { useCallback, useState } from 'react'
import { Modal, message } from 'antd'
import type { TFunction } from '../../../../../i18n/types'
import { useFileeConvert, useFileeReveal, useFileeWatch } from '../../../../../apis/filee'
import { useFileePick } from './useFileePick'
import type { FileeConvertBody, FileeWatchBody } from '../filee.types'
import type { FileeSettingsController } from './useFileeSettings'
import type { FileeCliController } from './useFileeCli'
import type { FileeEnginesController } from './useFileeEngines'
import type { FileeTasksController } from './useFileeTasks'
import type { FileeMcpController } from './useFileeMcpEnable'

// info 操作依赖
interface UseFileePanelActionsInput {
  t: TFunction
  cliReady: boolean
  settings: FileeSettingsController
  cli: FileeCliController
  engines: FileeEnginesController
  tasks: FileeTasksController
  mcp: FileeMcpController
}

// info 操作集合
export interface FileePanelActions {
  submittingConvert: boolean
  submittingWatch: boolean
  dirPending: boolean
  attachRoot: (node: HTMLDivElement | null) => void
  changeInstallDir: () => Promise<void>
  resetInstallDir: () => Promise<void>
  removeCli: () => void
  installEngine: (engineId: string) => Promise<void>
  removeEngine: (engineId: string, engineName: string) => void
  submitConvert: (body: FileeConvertBody) => Promise<boolean>
  submitWatch: (body: FileeWatchBody) => Promise<void>
  reveal: (filePath: string) => Promise<void>
  cancelTask: (taskId: string) => Promise<void>
  toggleMcp: (next: boolean) => Promise<void>
}

// info 解析弹窗挂载容器（挂到当前窗口根，避免被遮挡）
function resolveModalContainer(containerEl: HTMLElement | null): HTMLElement | false {
  return containerEl ?? document.getElementById('root') ?? false
}

// info 转换内核面板操作 Hook
export function useFileePanelActions(input: UseFileePanelActionsInput): FileePanelActions {
  const { t, cliReady, settings, cli, engines, tasks, mcp } = input
  const [containerEl, setContainerEl] = useState<HTMLElement | null>(null)
  const [submittingConvert, setSubmittingConvert] = useState(false)
  const [submittingWatch, setSubmittingWatch] = useState(false)
  const [dirPending, setDirPending] = useState(false)
  const [, convertRequest] = useFileeConvert()
  const [, watchRequest] = useFileeWatch()
  const [, revealRequest] = useFileeReveal()
  const { pickDirectory } = useFileePick()

  // info 根容器回调：定位设置浮层根作为弹窗挂载点
  const attachRoot = useCallback((node: HTMLDivElement | null) => {
    if (!node) return
    setContainerEl(node.closest<HTMLElement>('.ref-settings-root') ?? document.getElementById('root'))
  }, [])

  // info 保存目录并刷新 CLI 快照
  const applyInstallDir = useCallback(
    async (dir: string): Promise<void> => {
      try {
        await settings.save(dir)
        await cli.refresh()
        message.success(t('settings.filee.cli.dirSaveSuccess'))
      } catch {
        message.error(t('settings.filee.cli.dirSaveFailed'))
      }
    },
    [cli, settings, t],
  )

  // info 更改运行时目录（就绪时二次确认）
  const changeInstallDir = useCallback(async (): Promise<void> => {
    setDirPending(true)
    let dir: string | null = null
    try {
      dir = await pickDirectory(t('settings.filee.cli.installDir'))
    } finally {
      setDirPending(false)
    }
    if (!dir) return
    if (!cliReady) {
      await applyInstallDir(dir)
      return
    }
    Modal.confirm({
      title: t('settings.filee.cli.changeDirConfirmTitle'),
      content: t('settings.filee.cli.changeDirConfirmContent'),
      okText: t('settings.filee.cli.changeDirConfirmOk'),
      cancelText: t('settings.filee.cli.cancel'),
      getContainer: resolveModalContainer(containerEl),
      onOk: () => applyInstallDir(dir),
    })
  }, [applyInstallDir, cliReady, containerEl, pickDirectory, t])

  // info 恢复默认运行时目录
  const resetInstallDir = useCallback(async (): Promise<void> => {
    await applyInstallDir('')
  }, [applyInstallDir])

  // info 移除运行时
  const removeCli = useCallback(() => {
    Modal.confirm({
      title: t('settings.filee.cli.removeConfirmTitle'),
      content: t('settings.filee.cli.removeConfirmContent'),
      okText: t('settings.filee.cli.removeConfirmOk'),
      cancelText: t('settings.filee.cli.cancel'),
      okButtonProps: { danger: true },
      getContainer: resolveModalContainer(containerEl),
      onOk: () => cli.remove(),
    })
  }, [cli, containerEl, t])

  // info 安装引擎（失败提示）
  const installEngine = useCallback(
    async (engineId: string): Promise<void> => {
      try {
        await engines.install(engineId)
      } catch {
        message.error(t('settings.filee.engines.installFailed'))
      }
    },
    [engines, t],
  )

  // info 移除引擎（确认 + 失败提示）
  const removeEngine = useCallback(
    (engineId: string, engineName: string) => {
      Modal.confirm({
        title: t('settings.filee.engines.removeConfirmTitle'),
        content: t('settings.filee.engines.removeConfirmContent', { name: engineName }),
        okText: t('settings.filee.engines.removeConfirmOk'),
        cancelText: t('settings.filee.cli.cancel'),
        okButtonProps: { danger: true },
        getContainer: resolveModalContainer(containerEl),
        onOk: async () => {
          try {
            await engines.remove(engineId)
          } catch {
            message.error(t('settings.filee.engines.removeFailed'))
          }
        },
      })
    },
    [containerEl, engines, t],
  )

  // info 提交转换
  const submitConvert = useCallback(
    async (body: FileeConvertBody): Promise<boolean> => {
      setSubmittingConvert(true)
      try {
        await convertRequest({ data: body })
        message.success(t('settings.filee.convert.submitSuccess'))
        await tasks.refresh()
        return true
      } catch {
        message.error(t('settings.filee.convert.submitFailed'))
        return false
      } finally {
        setSubmittingConvert(false)
      }
    },
    [convertRequest, t, tasks],
  )

  // info 提交文件夹监听
  const submitWatch = useCallback(
    async (body: FileeWatchBody): Promise<void> => {
      setSubmittingWatch(true)
      try {
        await watchRequest({ data: body })
        message.success(t('settings.filee.watch.success'))
        await tasks.refresh()
      } catch {
        message.error(t('settings.filee.watch.failed'))
      } finally {
        setSubmittingWatch(false)
      }
    },
    [t, tasks, watchRequest],
  )

  // info 在文件夹中显示产物
  const reveal = useCallback(
    async (filePath: string): Promise<void> => {
      try {
        await revealRequest({ data: { filePath } })
      } catch {
        message.error(t('settings.filee.tasks.revealFailed'))
      }
    },
    [revealRequest, t],
  )

  // info 取消任务
  const cancelTask = useCallback(
    async (taskId: string): Promise<void> => {
      try {
        await tasks.cancel(taskId)
      } catch {
        message.error(t('settings.filee.tasks.cancelFailed'))
      }
    },
    [tasks, t],
  )

  // info 切换 Agent 工具
  const toggleMcp = useCallback(
    async (next: boolean): Promise<void> => {
      try {
        await mcp.toggle(next)
      } catch {
        message.error(t('settings.filee.mcp.toggleFailed'))
      }
    },
    [mcp, t],
  )

  return {
    submittingConvert,
    submittingWatch,
    dirPending,
    attachRoot,
    changeInstallDir,
    resetInstallDir,
    removeCli,
    installEngine,
    removeEngine,
    submitConvert,
    submitWatch,
    reveal,
    cancelTask,
    toggleMcp,
  }
}
