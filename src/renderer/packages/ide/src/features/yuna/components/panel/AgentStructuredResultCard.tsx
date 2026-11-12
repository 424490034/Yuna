/** AgentStructuredResultCard — 子代理结构化输出卡片。 */

import { useMemo } from 'react';
import { useI18n } from '../../i18n/I18nContext';

/** 组件参数 */
interface Props {
  /** 结构化结果（JSON 对象/数组） */
  result: unknown;
  /** 输出 schema 模式 */
  schemaMode?: 'strict' | 'permissive';
  /** 严格模式校验失败并回退宽松模式 */
  schemaFallback?: boolean;
}

/** 字段值转展示文本 */
function formatFieldValue(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return JSON.stringify(value, null, 2);
}

/** 结构化结果卡片 */
export function AgentStructuredResultCard({ result, schemaMode, schemaFallback }: Props) {
  const { t } = useI18n();
  /** 对象字段列表（非对象结果退化为整段文本） */
  const fields = useMemo(() => {
    if (typeof result !== 'object' || result === null || Array.isArray(result)) {
      return null;
    }
    return Object.entries(result as Record<string, unknown>);
  }, [result]);

  return (
    <div className="ref-agent-structured-result" data-testid="agent-structured-result">
      <div className="ref-agent-structured-head">
        <span className="ref-agent-structured-title">{t('agent.session.structuredTitle')}</span>
        {schemaMode ? (
          <span className="ref-agent-structured-mode">
            {schemaMode === 'strict'
              ? t('agent.session.schemaStrict')
              : t('agent.session.schemaPermissive')}
          </span>
        ) : null}
      </div>
      {schemaFallback ? (
        <div className="ref-agent-structured-fallback">{t('agent.session.schemaFallback')}</div>
      ) : null}
      {fields ? (
        <div className="ref-agent-structured-fields">
          {fields.map(([key, value]) => (
            <div key={key} className="ref-agent-structured-field">
              <span className="ref-agent-structured-key">{key}</span>
              <pre className="ref-agent-structured-value">{formatFieldValue(value)}</pre>
            </div>
          ))}
        </div>
      ) : (
        <pre className="ref-agent-structured-value">{JSON.stringify(result, null, 2)}</pre>
      )}
    </div>
  );
}
