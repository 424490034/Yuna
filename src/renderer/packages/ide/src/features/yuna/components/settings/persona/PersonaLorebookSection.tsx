/**
 * 人设配置：世界书只读列表与匹配预览。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  PersonaLorebookMatchSummary,
  PersonaLorebookSummary,
} from '../../../../../../../../../shared/ide/personaSettings';
import { useI18n } from '../../../../../../../agent-chat/src/i18n';

interface Props {
  /** yunaShell */
  shell: NonNullable<Window['yunaShell']> | null;
  /** 人设标识 */
  personaId: string;
}

/** 世界书读取响应 */
type LorebookResponse = {
  ok?: boolean;
  summary?: PersonaLorebookSummary | null;
};

/** 匹配预览响应 */
type PreviewResponse = {
  ok?: boolean;
  preview?: {
    summary: PersonaLorebookSummary;
    matched: PersonaLorebookMatchSummary[];
  } | null;
};

/** 位置文案键 */
const POSITION_KEYS: Record<number, string> = {
  0: 'persona.lorebookPosition.before',
  1: 'persona.lorebookPosition.after',
  2: 'persona.lorebookPosition.anTop',
  3: 'persona.lorebookPosition.anBottom',
  4: 'persona.lorebookPosition.atDepth',
  5: 'persona.lorebookPosition.emTop',
  6: 'persona.lorebookPosition.emBottom',
  7: 'persona.lorebookPosition.outlet',
};

/**
 * 世界书配置卡
 */
export function PersonaLorebookSection({ shell, personaId }: Props) {
  const { t } = useI18n();
  const [summary, setSummary] = useState<PersonaLorebookSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<PersonaLorebookMatchSummary[] | null>(null);
  const [testing, setTesting] = useState(false);

  /** 读取世界书摘要 */
  const load = useCallback(async () => {
    if (!shell || !personaId) {
      return;
    }
    setLoading(true);
    try {
      const result = (await shell.invoke('settings:agentPersonaReadLorebook', {
        id: personaId,
      })) as LorebookResponse | undefined;
      setSummary(result?.ok ? (result.summary ?? null) : null);
    } catch {
      setSummary(null);
    } finally {
      setLoading(false);
    }
  }, [shell, personaId]);

  useEffect(() => {
    void load();
  }, [load]);

  /** 测试匹配 */
  const handleTest = useCallback(async () => {
    if (!shell || testing || !text.trim()) {
      return;
    }
    setTesting(true);
    try {
      const result = (await shell.invoke('settings:agentPersonaPreviewLorebook', {
        id: personaId,
        text,
      })) as PreviewResponse | undefined;
      setPreview(result?.ok && result.preview ? result.preview.matched : []);
    } catch {
      setPreview([]);
    } finally {
      setTesting(false);
    }
  }, [shell, personaId, testing, text]);

  /** 位置文案 */
  const positionLabel = useCallback(
    (position: number): string => t(POSITION_KEYS[position] ?? 'persona.lorebookPosition.before'),
    [t],
  );

  /** 条目元信息 */
  const entryMeta = useMemo(
    () =>
      summary?.entries.map((entry) => ({
        ...entry,
        positionText: positionLabel(entry.position),
      })) ?? [],
    [summary, positionLabel],
  );

  if (loading) {
    return (
      <div className="ref-settings-agent-card">
        <div className="ref-settings-agent-card-title">{t('persona.lorebookTitle')}</div>
        <p className="ref-settings-agent-card-desc">{t('persona.loading')}</p>
      </div>
    );
  }
  if (!summary) {
    return (
      <div className="ref-settings-agent-card">
        <div className="ref-settings-agent-card-title">{t('persona.lorebookTitle')}</div>
        <p className="ref-settings-agent-card-desc ref-settings-a-desc-block">
          {t('persona.lorebookEmpty')}
        </p>
      </div>
    );
  }
  return (
    <div className="ref-settings-agent-card">
      <div className="ref-settings-agent-card-title">{t('persona.lorebookTitle')}</div>
      <div className="ref-persona-row-meta">
        <span className="ref-persona-badge">
          {t('persona.lorebookEntries', { count: String(summary.enabledCount) })}
        </span>
        <span className="ref-persona-badge">
          {t('persona.lorebookScanDepth', { count: String(summary.scanDepth) })}
        </span>
        <span className="ref-persona-badge">
          {summary.tokenBudget
            ? t('persona.lorebookBudgetFixed', { count: String(summary.tokenBudget) })
            : t('persona.lorebookBudgetPercent')}
        </span>
        {summary.recursive ? (
          <span className="ref-persona-badge">{t('persona.lorebookRecursive')}</span>
        ) : null}
      </div>
      <p className="ref-settings-agent-card-desc ref-settings-a-desc-block">
        {t('persona.lorebookDesc')}
      </p>
      <div className="ref-persona-lorebook-list">
        {entryMeta.map((entry) => (
          <div className="ref-persona-lorebook-entry" key={entry.uid}>
            <div className="ref-persona-lorebook-entry-head">
              <span className="ref-persona-lorebook-entry-name">{entry.comment}</span>
              <span className="ref-persona-badge">{entry.positionText}</span>
              <span className="ref-persona-badge">
                {entry.enabled ? t('persona.enabled') : t('persona.disabled')}
              </span>
              {entry.constant ? (
                <span className="ref-persona-badge">{t('persona.lorebookConstant')}</span>
              ) : null}
            </div>
            <div className="ref-persona-lorebook-entry-keys">
              {entry.keys.join(' / ')}
              {entry.secondaryKeys.length > 0
                ? ` · ${entry.secondaryKeys.join(' / ')}`
                : ''}
            </div>
            <div className="ref-persona-lorebook-entry-meta">
              <span>{t('persona.lorebookOrder', { count: String(entry.order) })}</span>
              {entry.group ? <span>{entry.group}</span> : null}
              {entry.sticky ? (
                <span>{t('persona.lorebookSticky', { count: String(entry.sticky) })}</span>
              ) : null}
              {entry.cooldown ? (
                <span>{t('persona.lorebookCooldown', { count: String(entry.cooldown) })}</span>
              ) : null}
              {entry.delay ? (
                <span>{t('persona.lorebookDelay', { count: String(entry.delay) })}</span>
              ) : null}
            </div>
          </div>
        ))}
      </div>
      <div className="ref-persona-lorebook-test">
        <div className="ref-settings-field ref-settings-field--compact">
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={t('persona.lorebookTestPlaceholder')}
            rows={3}
          />
        </div>
        <div className="ref-persona-toolbar">
          <button
            type="button"
            className="ref-settings-agent-new-btn"
            disabled={testing || text.trim().length === 0}
            onClick={() => void handleTest()}
          >
            {testing ? t('persona.loading') : t('persona.lorebookTest')}
          </button>
        </div>
        {preview ? (
          preview.length > 0 ? (
            <div className="ref-persona-lorebook-preview">
              {preview.map((entry) => (
                <div className="ref-persona-lorebook-preview-item" key={entry.uid}>
                  <div className="ref-persona-lorebook-entry-head">
                    <span className="ref-persona-lorebook-entry-name">{entry.comment}</span>
                    <span className="ref-persona-badge">
                      {positionLabel(entry.position)}
                    </span>
                  </div>
                  <p className="ref-persona-lorebook-preview-content">{entry.content}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="ref-settings-agent-card-desc ref-settings-a-desc-block">
              {t('persona.lorebookTestEmpty')}
            </p>
          )
        ) : null}
      </div>
    </div>
  );
}
