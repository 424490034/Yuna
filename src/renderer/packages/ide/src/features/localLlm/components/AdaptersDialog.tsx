/**
 * LoRA 适配器列表窗口：从模型扫描结果中汇总已配对的适配器及其兼容模型。
 */
import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { Modal } from 'antd';
import styled from 'styled-components';
import type { LocalLlmModelSummary } from '../../../../../../../shared/localLlm/contracts';
import { getYunaRootPopupContainer } from '../../../../../agent-chat/src/utils/yunaPopupContainer';
import { useLocalLlmT } from '../i18n/useLocalLlmT';
import { localLlmTheme as theme } from '../theme/localLlmTheme';

// 列表容器
const AdapterList = styled.ul`
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// 单个适配器条目
const AdapterItem = styled.li`
  padding: 10px 12px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-md);
  background: ${theme.background};
`;

// 适配器文件路径
const AdapterPath = styled.div`
  color: ${theme.textPrimary};
  font-family: var(--void-code-font-family);
  font-size: var(--void-font-size-sm);
  overflow-wrap: anywhere;
`;

// 适配器兼容模型列表
const AdapterModels = styled.div`
  margin-top: 4px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// 空列表提示
const AdapterEmpty = styled.div`
  padding: 24px 12px;
  text-align: center;
  color: ${theme.textMuted};
`;

// 适配器窗口属性
interface AdaptersDialogProps {
  // 是否打开
  open: boolean;
  // 关闭
  onClose: () => void;
  // 当前模型列表
  models: LocalLlmModelSummary[];
}

// LoRA 适配器列表窗口
export function AdaptersDialog(props: AdaptersDialogProps): ReactElement {
  const t = useLocalLlmT();
  // 汇总每个适配器及其关联模型
  const adapters = useMemo(() => {
    const byPath = new Map<
      string,
      {
        models: string[];
        architecture: string | null;
        loraAlpha: number | null;
        baseModel: string | null;
      }
    >();
    for (const model of props.models) {
      const details = new Map(
        (model.resources.loraDetails ?? []).map((item) => [item.file, item]),
      );
      for (const path of model.resources.loraFiles ?? []) {
        const entry = byPath.get(path) ?? {
          models: [] as string[],
          architecture: details.get(path)?.architecture ?? null,
          loraAlpha: details.get(path)?.loraAlpha ?? null,
          baseModel: details.get(path)?.baseModel ?? null,
        };
        if (!entry.models.includes(model.displayName)) {
          entry.models.push(model.displayName);
        }
        byPath.set(path, entry);
      }
    }
    return [...byPath.entries()]
      .map(([path, entry]) => ({ path, ...entry, models: entry.models.sort() }))
      .sort((left, right) => left.path.localeCompare(right.path));
  }, [props.models]);

  return (
    <Modal
      rootClassName="local-llm-modal"
      open={props.open}
      title={t('llm.LoRA 适配器')}
      footer={null}
      width={680}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <AdapterModels>
        {t('llm.共 {{p0}} 个已配对适配器，点击模型加载表单中的 LoRA 选择可使用。', {
          p0: adapters.length,
        })}
      </AdapterModels>
      {adapters.length > 0 ? (
        <AdapterList aria-label={t('llm.LoRA 适配器列表')}>
          {adapters.map((adapter) => (
            <AdapterItem key={adapter.path}>
              <AdapterPath>{adapter.path}</AdapterPath>
              <AdapterModels>
                {[
                  adapter.architecture
                    ? t('llm.架构：{{p0}}', { p0: adapter.architecture })
                    : null,
                  adapter.loraAlpha !== null
                    ? t('llm.alpha：{{p0}}', { p0: adapter.loraAlpha })
                    : null,
                  adapter.baseModel ? t('llm.基础模型：{{p0}}', { p0: adapter.baseModel }) : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || t('llm.元数据未知')}
              </AdapterModels>
              <AdapterModels>
                {t('llm.兼容模型：{{p0}}', { p0: adapter.models.join(', ') })}
              </AdapterModels>
            </AdapterItem>
          ))}
        </AdapterList>
      ) : (
        <AdapterEmpty>{t('llm.当前扫描结果中没有已配对的 LoRA 适配器。')}</AdapterEmpty>
      )}
    </Modal>
  );
}
