// info 模型浮层列表：渲染模型行、空态与保存提示（定位与编辑态由外层承载）
import { Fragment } from 'react';
import { useI18n } from '../../i18n';
import { PLUGIN_MODEL_GROUP } from '../../utils/modelSelectorIndex';
import type { ModelPickerItem } from '../menus/ModelPickerDropdown';

// info 模型列表属性
export interface ModelPickerListProps {
  // info 可选模型
  items: ModelPickerItem[];
  // info 当前选中模型
  selectedId: string;
  // info 模型保存中
  saving: boolean;
  // info 空态文案
  emptyHint: string;
  // info 选择模型
  onSelectModel: (modelId: string) => void;
  // info 进入模型编辑面板
  onEditModel: (modelId: string) => void;
  // info 注册选项节点（供焦点与方向键导航）
  registerOption: (index: number, el: HTMLDivElement | null) => void;
}

// info 模型列表实现
export function ModelPickerList({
  items,
  selectedId,
  saving,
  emptyHint,
  onSelectModel,
  onEditModel,
  registerOption,
}: ModelPickerListProps) {
  const { t } = useI18n();

  return (
    <>
      {saving ? (
        <div className="ref-model-dd-saving" role="status">
          <span className="ref-inline-spinner" aria-hidden />
          <span>{t('modelPicker.saving')}</span>
        </div>
      ) : null}
      {items.length === 0 ? (
        <div className="ref-model-dd-empty">
          <p className="ref-model-dd-empty-text">{emptyHint}</p>
        </div>
      ) : (
        <div className="ref-model-dd-inner">
          {items.map((item, index) => {
            // info 当前行是否为已选模型
            const selected = item.id === selectedId;
            // info 是否为插件模型行（与内置模型同样可选中、可编辑能力开关）
            const isPluginItem = item.group === PLUGIN_MODEL_GROUP;
            // info 插件模型分组标题：首个插件行前插入一次
            const showPluginGroupHeader =
              isPluginItem && (index === 0 || items[index - 1]?.group !== PLUGIN_MODEL_GROUP);
            return (
              <Fragment key={item.id}>
                {showPluginGroupHeader ? (
                  <div className="ref-model-dd-group" role="presentation">
                    {t('modelPicker.groupPlugin')}
                  </div>
                ) : null}
                <div
                  ref={(el) => registerOption(index, el)}
                  role="option"
                  tabIndex={-1}
                  aria-selected={selected}
                  aria-disabled={saving || undefined}
                  className={`ref-model-dd-row ref-model-dd-row--list${selected ? ' is-selected' : ''}${isPluginItem ? ' is-plugin' : ''}`}
                  data-model-id={item.id}
                  onClick={() => {
                    // info 插件模型与内置模型一致：点击切换当前模型（调用侧走插件适配器路由）
                    if (!saving) {
                      onSelectModel(item.id);
                    }
                  }}
                >
                  <span className="ref-model-dd-main">
                    <span className="ref-model-dd-title-row">
                      <span className="ref-model-dd-label" title={item.label}>
                        {item.label}
                      </span>
                    </span>
                    {item.providerLabel ? (
                      <span className="ref-model-dd-provider-meta" title={item.providerLabel}>
                        {item.providerLabel}
                      </span>
                    ) : null}
                    {item.description ? (
                      <span className="ref-model-dd-sub">{item.description}</span>
                    ) : null}
                  </span>
                  <div className="ref-model-dd-trailing">
                    <button
                      type="button"
                      className="ref-model-dd-edit"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        if (!saving) {
                          onEditModel(item.id);
                        }
                      }}
                    >
                      {t('modelPicker.edit')}
                    </button>
                    {selected ? (
                      <span className="ref-model-dd-check" aria-hidden>
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                        >
                          <path d="M20 6L9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </span>
                    ) : null}
                  </div>
                </div>
              </Fragment>
            );
          })}
        </div>
      )}
    </>
  );
}
