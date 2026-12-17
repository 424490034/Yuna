import { useCallback, useEffect, useRef, useState } from 'react'
import { api, setSettings } from '../store'
import type { Settings } from '../types'
import { t } from '../i18n'
import { Icon } from '../icons'
import { Section } from './settingsKit'
import { notice } from './Dialog'

/** 常用浏览器中继状态快照（只取界面展示需要的字段） */
type RelayStatus = {
  service?: { url?: string; running?: boolean; connected?: boolean }
  extension?: { installed?: boolean; needsUpdate?: boolean; needsReload?: boolean }
  browser?: { kind?: string; label?: string }
}

/** 状态查询返回：ok=false 时 error 说明原因（比如 IDE 桥未连接） */
type RelayResult = { ok: boolean; status?: RelayStatus; error?: string }

/** 查询常用浏览器中继状态；ensure 为真时由宿主按需拉起中继并升级扩展 */
async function queryRelay(ensure: boolean): Promise<RelayResult> {
  return api<RelayResult>(`/osa/api/computer/browser-relay?ensure=${ensure ? 1 : 0}`)
}

/** 本机电脑的常用浏览器调用开关与状态说明：只有总开关，浏览器偏好、扩展安装与登录态仍在 IDE 的「外部调用」里配置 */
export function HostRelayBrowser({ on }: { on: boolean }) {
  const [enabled, setEnabled] = useState(on)
  const [saving, setSaving] = useState(false)
  const [checking, setChecking] = useState(false)
  const [info, setInfo] = useState<RelayResult | null>(null)
  // 查询序号：并发/过期响应只采纳最新一次
  const seq = useRef(0)

  /** 查询状态：拉起中继并检测扩展（进行中不重复触发） */
  const probe = useCallback(async () => {
    const id = ++seq.current
    setChecking(true)
    try {
      const r = await queryRelay(true)
      if (id === seq.current) setInfo(r)
    } catch (e) {
      if (id === seq.current) setInfo({ ok: false, error: (e as Error).message })
    } finally {
      if (id === seq.current) setChecking(false)
    }
  }, [])

  // 打开设置页或重新开启开关时查询一次并拉起中继；关闭时不查询，不轮询
  useEffect(() => {
    if (!enabled) return
    void probe()
  }, [enabled, probe])

  /** 切换开关：请求期间禁用防重复；关闭时清空状态并丢弃进行中的查询结果 */
  const toggle = async (v: boolean) => {
    if (saving || checking) return
    setSaving(true)
    try {
      setSettings(await api<Settings>('/osa/api/settings', { method: 'PUT', body: { computer_host_relay_browser: v } }))
      if (!v) {
        seq.current += 1
        setChecking(false)
        setInfo(null)
      }
      setEnabled(v)
    } catch (e) {
      notice((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const st = info?.status
  // 状态文案：与后端判定保持同一口径（扩展已安装 + 服务已连接 + 浏览器可用才算生效）
  let statusText = ''
  let tone: 'ok' | 'warn' = 'warn'
  if (!enabled) {
    statusText = t('已关闭：浏览器任务总是使用 Bot 自己的 Chrome。')
  } else if (checking && !info) {
    statusText = t('正在检测常用浏览器…')
  } else if (!info || !info.ok) {
    statusText = t('暂时检测不到常用浏览器（{error}），任务会使用 Bot 自己的 Chrome。', { error: info?.error || t('读取失败') })
  } else if (!st?.extension?.installed) {
    statusText = t('常用浏览器还没装扩展：任务会使用 Bot 自己的 Chrome。可在 IDE 的「外部调用」里安装扩展。')
  } else if (!st?.service?.running || !st?.service?.connected) {
    statusText = t('常用浏览器扩展还没连上：请在常用浏览器里打开扩展。任务会先使用 Bot 自己的 Chrome。')
  } else if (st?.browser?.kind === 'unsupported') {
    statusText = t('没找到可用的常用浏览器：任务会使用 Bot 自己的 Chrome。')
  } else {
    tone = 'ok'
    statusText = t('已连接 {name}：任务优先使用你的常用浏览器，每个任务一个独立标签页；遇到不支持的操作时会改用 Bot 自己的 Chrome。', { name: st?.browser?.label || t('常用浏览器') })
    if (st?.extension?.needsUpdate) {
      statusText += ' ' + t('扩展有新版本，可到 IDE 的「外部调用」里更新。')
    }
  }

  return (
    <Section
      title={t('常用浏览器')}
      desc={t('检测常用浏览器是否已安装并连接搭桥扩展：可用时优先在常用浏览器里做事，否则使用 Bot 自己的 Chrome。')}
      action={
        <button
          type="button"
          className="icon-btn"
          disabled={!enabled || checking || saving}
          title={t('刷新状态')}
          aria-label={t('刷新状态')}
          onClick={() => { if (!checking && !saving) void probe() }}
        >
          <Icon name="refresh" size={15} />
        </button>
      }
    >
      <div className="pc-relay">
        <label className="pc-relay-row">
          <input type="checkbox" checked={enabled} disabled={saving || checking} onChange={e => { void toggle(e.target.checked) }} />
          <span>{t('优先用常用浏览器（需要已安装扩展）')}</span>
          {saving && <span className="muted small">{t('保存中…')}</span>}
        </label>
        <div className={'pc-relay-status ' + tone}>
          <Icon name={tone === 'ok' ? 'check' : 'alert'} size={14} />
          <span>{statusText}</span>
        </div>
        <p className="muted small">{t('浏览器偏好、扩展安装和登录状态仍在 IDE 的「外部调用」里配置。')}</p>
      </div>
    </Section>
  )
}
