import { useEffect, useState } from 'react'
import type { BotWorkspace } from '../types'
import { OSA_BASE } from '../store'
import { t } from '../i18n'
import { Icon } from '../icons'

// nodeServer 直连调用（裸 /api，POST 直连，不使用统一请求封装）：
// /osa 前缀会被反代给 osa-server，工作区 RPC 只在 nodeServer 上
const nodePost = async <T,>(path: string, body: unknown): Promise<T> => {
  const r = await fetch(OSA_BASE() + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const j = await r.json().catch(() => null)
  if (!r.ok || !j || j.success !== true) throw new Error((j && j.error) || `HTTP ${r.status}`)
  return j.data as T
}

const base_name = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() || p

// 工作区选择器：候选 = IDE 最近工作区 + 其他 Bot 已绑定的既有工作区；也可以手填绝对路径加进来。
// 值是绑定列表（Bot 的 workspaces），增删都在本地做，保存时随表单一起提交
export default function WorkspacePicker({ value, onChange, extraCandidates = [] }: { value: BotWorkspace[]; onChange: (v: BotWorkspace[]) => void; extraCandidates?: { path: string; name: string }[] }) {
  const [cands, setCands] = useState<string[]>([])   // 候选路径（最近的文件夹）
  const [text, setText] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    let live = true
    nodePost<{ paths?: string[]; recents?: { path: string; kind: string }[] }>('/api/ide/workspace/rpc', {
      action: 'workspace:listRecents', args: [],
    })
      .then(d => {
        if (!live) return
        const ps = (d.paths || []).concat((d.recents || []).filter(r => r.kind === 'folder').map(r => r.path))
        setCands([...new Set(ps)].slice(0, 30))
      })
      .catch(() => { if (live) setCands([]) })   // IDE 没连上：候选为空，手填仍然可用
    return () => { live = false }
  }, [])

  const has = (p: string) => value.some(w => w.path.replace(/\\/g, '/').toLowerCase() === p.replace(/\\/g, '/').toLowerCase())
  // 候选去重键：IDE 最近工作区与既有工作区可能重叠，统一按归一化路径合并，既有工作区优先（带 Bot 维护过的名字）
  const samePath = (a: string, b: string) => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase()
  const extra = extraCandidates.filter((e, i) => extraCandidates.findIndex(x => samePath(x.path, e.path)) === i)
  const ideLeftover = cands.filter(p => !extra.some(e => samePath(e.path, p)))

  const add = () => {
    const p = text.trim()
    setErr('')
    setText('')
    if (!p) return
    if (has(p)) { setErr(t('这个工作区已经在列表里了')); return }
    onChange([...value, { path: p, name: base_name(p) }])
  }

  return (
    <div className="ws-picker">
      <div className="ws-picked">
        {value.length === 0 && <span className="muted small">{t('还没绑定工作区')}</span>}
        {value.map(w => (
          <span key={w.path} className="tag">
            {w.name || w.path}
            <button className="tag-x" title={t('移除')} onClick={() => onChange(value.filter(x => x.path !== w.path))}><Icon name="x" size={12} /></button>
          </span>
        ))}
      </div>
      <div className="env-row">
        <input value={text} placeholder={t('输入工作区的绝对路径，回车添加')}
          onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add() } }} />
        <button className="btn" disabled={!text.trim()} onClick={add}>{t('添加')}</button>
      </div>
      {err && <div className="error-line">{err}</div>}
      {extra.length > 0 && (
        <div className="ws-cands">
          <div className="muted small ws-cand-group">{t('已有工作区')}</div>
          {extra.filter(e => !has(e.path)).map(e => (
            <button key={e.path} className="ws-cand" title={e.path} onClick={() => onChange([...value, { path: e.path, name: e.name || base_name(e.path) }])}>
              {e.name || base_name(e.path)}
              <span className="muted small ws-cand-path">{e.path}</span>
            </button>
          ))}
        </div>
      )}
      {ideLeftover.length > 0 && (
        <div className="ws-cands">
          <div className="muted small ws-cand-group">{t('最近使用')}</div>
          {ideLeftover.filter(p => !has(p)).map(p => (
            <button key={p} className="ws-cand" title={p} onClick={() => onChange([...value, { path: p, name: base_name(p) }])}>
              {base_name(p)}
              <span className="muted small ws-cand-path">{p}</span>
            </button>
          ))}
        </div>
      )}
      <p className="muted small">{t('绑定后，这个助手只在这些工作区里干活。IDE 里删除被绑定的工作区时会被拦下来。')}</p>
    </div>
  )
}
