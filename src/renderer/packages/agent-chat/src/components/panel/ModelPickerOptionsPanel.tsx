// info 模型编辑面板：抽屉内模型浮层的右侧选项内容（仅渲染选项，不含管理入口）
import { useI18n } from '../../i18n';
import { THINKING_EFFORT_IDS, type ThinkingLevel } from '../../types/ipcTypes';

// info 模型编辑面板属性
export interface ModelPickerOptionsPanelProps {
  // info 当前编辑的模型展示名
  modelLabel: string;
  // info 当前编辑的模型说明
  modelDescription: string;
  // info 当前模型思考档位
  thinkingLevel: ThinkingLevel;
  // info 当前模型是否开启更大上下文
  maxContextOn: boolean;
  // info 当前模型是否开启多模态
  multimodalOn: boolean;
  // info 写入思考档位
  onThinkingLevelChange: (level: ThinkingLevel) => void;
  // info 切换更大上下文
  onMaxContextChange: (on: boolean) => void;
  // info 切换多模态
  onMultimodalChange: (on: boolean) => void;
  // info 返回模型列表
  onBack: () => void;
}

// info 模型编辑面板实现
export function ModelPickerOptionsPanel({
  modelLabel,
  modelDescription,
  thinkingLevel,
  maxContextOn,
  multimodalOn,
  onThinkingLevelChange,
  onMaxContextChange,
  onMultimodalChange,
  onBack,
}: ModelPickerOptionsPanelProps) {
  const { t } = useI18n();
  // info 思考档位为 off 时表示关闭
  const thinkingOn = thinkingLevel !== 'off';

  // info 切换思考开关：开启时恢复缺省高强度或既有档位
  const setThinkingToggle = (on: boolean) => {
    if (on) {
      onThinkingLevelChange(thinkingLevel === 'off' ? 'high' : thinkingLevel);
      return;
    }
    onThinkingLevelChange('off');
  };

  return (
    <>
      <button type="button" className="ref-model-opts-collapse" onClick={onBack}>
        <svg
          className="ref-model-opts-collapse-chev"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          aria-hidden
        >
          <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {t('thinking.collapsePanel')}
      </button>

      <div className="ref-model-opts-focus">
        <span className="ref-model-opts-focus-name">{modelLabel || '—'}</span>
        <p className="ref-model-opts-focus-desc">{modelDescription}</p>
      </div>

      <p className="ref-model-opts-hint">{t('thinking.panelHint')}</p>

      <div className="ref-model-opts-section">{t('thinking.section.options')}</div>
      <div className="ref-model-opts-toggle-row">
        <span className="ref-model-opts-toggle-label">{t('thinking.toggleLabel')}</span>
        <button
          type="button"
          className={`ref-model-opts-switch ${thinkingOn ? 'is-on' : ''}`}
          role="switch"
          aria-checked={thinkingOn}
          onClick={() => setThinkingToggle(!thinkingOn)}
        >
          <span className="ref-model-opts-switch-knob" />
        </button>
      </div>

      <div className="ref-model-opts-section">{t('thinking.section.effort')}</div>
      <div className={`ref-model-opts-effort-tags ${!thinkingOn ? 'is-disabled' : ''}`}>
        {THINKING_EFFORT_IDS.map((id) => {
          // info 仅思考开启时高亮当前档位
          const active = thinkingOn && thinkingLevel === id;
          return (
            <button
              key={id}
              type="button"
              className={`ref-model-opts-effort-tag ${active ? 'is-active' : ''}`}
              disabled={!thinkingOn}
              onClick={() => onThinkingLevelChange(id)}
            >
              {t(`thinking.effort.${id}`)}
            </button>
          );
        })}
      </div>

      <div className="ref-model-opts-switchblock">
        <div className="ref-model-opts-switchblock-row">
          <span className="ref-model-opts-switchblock-label">{t('modelPicker.multimodalTitle')}</span>
          <button
            type="button"
            className={`ref-model-opts-switch ${multimodalOn ? 'is-on' : ''}`}
            role="switch"
            aria-checked={multimodalOn}
            onClick={() => onMultimodalChange(!multimodalOn)}
          >
            <span className="ref-model-opts-switch-knob" />
          </button>
        </div>
        <p className="ref-model-opts-switchblock-desc">{t('modelPicker.multimodalDesc')}</p>
      </div>

      <div className="ref-model-opts-switchblock">
        <div className="ref-model-opts-switchblock-row">
          <span className="ref-model-opts-switchblock-label">{t('modelPicker.maxContextTitle')}</span>
          <button
            type="button"
            className={`ref-model-opts-switch ${maxContextOn ? 'is-on' : ''}`}
            role="switch"
            aria-checked={maxContextOn}
            onClick={() => onMaxContextChange(!maxContextOn)}
          >
            <span className="ref-model-opts-switch-knob" />
          </button>
        </div>
        <p className="ref-model-opts-switchblock-desc">{t('modelPicker.maxContextDesc')}</p>
      </div>
    </>
  );
}
