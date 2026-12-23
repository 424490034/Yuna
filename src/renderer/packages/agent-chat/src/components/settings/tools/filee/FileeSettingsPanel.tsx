// info 转换内核设置面板
// info 仅做组装：读取各 Hook 状态并渲染六个区块

import { useEffect, useRef } from 'react'
import { useI18n } from '../../../../i18n'
import { message } from 'antd'
import { useCallback } from 'react'
import { FileeCliCard } from './components/FileeCliCard'
import { FileeEngineList } from './components/FileeEngineList'
import { FileeConvertForm } from './components/FileeConvertForm'
import { FileeCleanCard } from './components/FileeCleanCard'
import { FileeBeautifyCard } from './components/FileeBeautifyCard'
import { FileePdfPreferCard } from './components/FileePdfPreferCard'
import { FileeWatchForm } from './components/FileeWatchForm'
import { FileeTaskList } from './components/FileeTaskList'
import { FileeMcpCard } from './components/FileeMcpCard'
import { useFileeSettings } from './hooks/useFileeSettings'
import { useFileeCli } from './hooks/useFileeCli'
import { useFileeEngines } from './hooks/useFileeEngines'
import { useFileeTasks } from './hooks/useFileeTasks'
import { useFileeMcpEnable } from './hooks/useFileeMcpEnable'
import { useFileeFormats } from './hooks/useFileeFormats'
import { useFileePanelActions } from './hooks/useFileePanelActions'

// info 面板属性
export interface FileeSettingsPanelProps {
  /** 面板是否可见（驱动轮询启停） */
  active: boolean
}

// info 转换内核设置面板
export function FileeSettingsPanel(props: FileeSettingsPanelProps) {
  const { active } = props
  const { t } = useI18n()
  const settingsController = useFileeSettings(active)
  const cliController = useFileeCli(active)
  const enginesController = useFileeEngines(active)
  const tasksController = useFileeTasks(active)
  const mcpController = useFileeMcpEnable(active)
  // info 格式清单提升到面板级：转换/监听两个表单共用一次请求，避免重复拉取
  const formatsController = useFileeFormats()
  const loadFormatsRef = useRef(formatsController.load)
  loadFormatsRef.current = formatsController.load
  useEffect(() => {
    void loadFormatsRef.current().catch(() => undefined)
  }, [])
  const actions = useFileePanelActions({
    t,
    cliReady: cliController.snapshot?.status === 'ready',
    settings: settingsController,
    cli: cliController,
    engines: enginesController,
    tasks: tasksController,
    mcp: mcpController,
  })

  // info 切换格式清洗开关（保存失败提示）
  const handleToggleClean = useCallback(
    (next: boolean) => {
      void settingsController
        .save({ cleanEnabled: next })
        .catch(() => message.error(t('settings.filee.clean.saveFailed')))
    },
    [settingsController, t],
  )

  // info 切换内容美化开关（与格式清洗互斥，保存失败提示）
  const handleToggleBeautify = useCallback(
    (next: boolean) => {
      void settingsController
        .save({ beautifyEnabled: next })
        .catch(() => message.error(t('settings.filee.beautify.saveFailed')))
    },
    [settingsController, t],
  )

  // info 切换 PDF 优先 LibreOffice 开关（保存失败提示）
  const handleTogglePdfPrefer = useCallback(
    (next: boolean) => {
      void settingsController
        .save({ pdfPreferLibreOffice: next })
        .catch(() => message.error(t('settings.filee.pdfEngine.saveFailed')))
    },
    [settingsController, t],
  )

  return (
    <div className="ref-settings-panel ref-filee-panel">
      <p className="ref-settings-lead">{t('settings.filee.lead')}</p>

      <FileeCliCard
        snapshot={cliController.snapshot}
        loading={cliController.loading || settingsController.loading}
        pending={cliController.pending}
        settings={settingsController.settings}
        settingsSaving={settingsController.saving || actions.dirPending}
        t={t}
        onChangeInstallDir={() => void actions.changeInstallDir()}
        onResetInstallDir={() => void actions.resetInstallDir()}
        onDownload={() => void cliController.download()}
        onCancel={() => void cliController.cancel()}
        onRemove={actions.removeCli}
      />

      <FileeEngineList
        snapshot={enginesController.snapshot}
        loading={enginesController.loading}
        pendingEngineId={enginesController.pendingEngineId}
        t={t}
        onInstall={(engineId) => void actions.installEngine(engineId)}
        onRemove={actions.removeEngine}
        onCancel={(engineId) => void enginesController.cancel(engineId)}
      />

      <FileeConvertForm
        cliReady={cliController.snapshot?.status === 'ready'}
        submitting={actions.submittingConvert}
        formats={formatsController}
        t={t}
        onSubmit={actions.submitConvert}
      />

      <FileeCleanCard
        enabled={settingsController.settings?.cleanEnabled === true}
        configured={settingsController.settings?.formatCleanConfigured === true}
        modelLabel={
          settingsController.settings?.formatCleanModelLabel ||
          settingsController.settings?.formatCleanModelId ||
          ''
        }
        inherited={settingsController.settings?.formatCleanInherited === true}
        saving={settingsController.saving}
        t={t}
        onToggle={handleToggleClean}
      />

      <FileeBeautifyCard
        enabled={settingsController.settings?.beautifyEnabled === true}
        configured={settingsController.settings?.formatBeautifyConfigured === true}
        modelLabel={
          settingsController.settings?.formatBeautifyModelLabel ||
          settingsController.settings?.formatBeautifyModelId ||
          ''
        }
        inherited={settingsController.settings?.formatBeautifyInherited === true}
        saving={settingsController.saving}
        t={t}
        onToggle={handleToggleBeautify}
      />

      <FileePdfPreferCard
        enabled={settingsController.settings?.pdfPreferLibreOffice === true}
        saving={settingsController.saving}
        t={t}
        onToggle={handleTogglePdfPrefer}
      />

      <FileeWatchForm
        cliReady={cliController.snapshot?.status === 'ready'}
        submitting={actions.submittingWatch}
        formats={formatsController}
        t={t}
        onSubmit={actions.submitWatch}
      />

      <FileeTaskList
        tasks={tasksController.tasks}
        loading={tasksController.loading}
        pendingTaskId={tasksController.pendingTaskId}
        t={t}
        onRefresh={() => tasksController.refresh()}
        onCancel={(taskId) => void actions.cancelTask(taskId)}
        onReveal={(filePath) => actions.reveal(filePath)}
      />

      <FileeMcpCard
        enabled={mcpController.enabled}
        toolCount={mcpController.toolCount}
        loading={mcpController.loading}
        toggling={mcpController.toggling}
        t={t}
        onToggle={(next) => void actions.toggleMcp(next)}
      />
    </div>
  )
}

export default FileeSettingsPanel
