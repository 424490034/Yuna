import { useMemo, useState } from 'react'
import { Icon } from '../icons'
import { lang, t } from '../i18n'
import {
  PERSONA_CATEGORIES,
  PERSONA_PRESETS,
  localizedPersonaText,
  type PersonaCategory,
  type PersonaPreset,
} from './personaPresets'

// 新建预设助手的第一步：先选预设人设（参考 IDE 专家团），选中后再进入名字、工作区和人设配置
export default function PersonaPicker({ onBack, onPick }: { onBack: () => void; onPick: (p: PersonaPreset) => void }) {
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<PersonaCategory | 'all'>('all')
  const lq = q.trim().toLowerCase()
  const list = useMemo(() => PERSONA_PRESETS.filter(p => {
    if (cat !== 'all' && p.category !== cat) return false
    if (!lq) return true
    const hay = [p.name.zh, p.name.en, p.summary.zh, p.summary.en, p.instructions.zh, p.instructions.en].join('\n').toLowerCase()
    return hay.includes(lq)
  }), [cat, lq])
  return (
    <div className="persona-pick">
      <button className="back-link" onClick={onBack}><Icon name="left" size={14} />{t('从模板选')}</button>
      <p className="muted small">{t('先选一个预设人设（参考 IDE 专家团），下一步再填名字、工作区和人设内容。')}</p>
      <div className="persona-search">
        <Icon name="search" size={14} />
        <input autoFocus value={q} placeholder={t('搜索人设，例如：前端、测试、评审')} onChange={e => setQ(e.target.value)} />
        {q && <button className="icon-btn" onClick={() => setQ('')} title={t('清空')}><Icon name="x" size={14} /></button>}
      </div>
      <div className="persona-cats">
        <button className={'persona-cat' + (cat === 'all' ? ' on' : '')} onClick={() => setCat('all')}>{t('全部')} {PERSONA_PRESETS.length}</button>
        {PERSONA_CATEGORIES.map(c => {
          const count = PERSONA_PRESETS.filter(p => p.category === c.id).length
          return (
            <button key={c.id} className={'persona-cat' + (cat === c.id ? ' on' : '')} onClick={() => setCat(c.id)}>
              {localizedPersonaText(c.name, lang)} {count}
            </button>
          )
        })}
      </div>
      {list.length === 0 ? <div className="muted small persona-empty">{t('没有找到匹配的人设，换个关键词试试。')}</div> : (
        <div className="persona-groups">
          {PERSONA_CATEGORIES.map(cat => {
            const items = list.filter(p => p.category === cat.id)
            if (!items.length) return null
            return (
              <div key={cat.id} className="persona-group">
                <div className="persona-group-name">{localizedPersonaText(cat.name, lang)}</div>
                <div className="persona-grid">
                  {items.map(p => (
                    <button key={p.id} className="persona-card" onClick={() => onPick(p)}>
                      <b>{localizedPersonaText(p.name, lang)}</b>
                      <span>{localizedPersonaText(p.summary, lang)}</span>
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
