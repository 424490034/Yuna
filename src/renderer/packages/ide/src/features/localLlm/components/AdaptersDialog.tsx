/**
 * LoRA 适配器列表窗口：从模型扫描结果中汇总已配对的适配器及其兼容模型。
 */
import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { Modal } from 'antd';
import styled from 'styled-components';
import type { LocalLlmModelSummary } from '../../../../../../../shared/localLlm/contracts';
import { getYunaRootPopupContainer } from '../../yuna/utils/yunaPopupContainer';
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
  // 汇总每个适配器及其关联模型
  const adapters = useMemo(() => {
    const byPath = new Map<string, string[]>();
    for (const model of props.models) {
      for (const path of model.resources.loraFiles ?? []) {
        const names = byPath.get(path) ?? [];
        if (!names.includes(model.displayName)) {
          names.push(model.displayName);
        }
        byPath.set(path, names);
      }
    }
    return [...byPath.entries()]
      .map(([path, models]) => ({ path, models: models.sort() }))
      .sort((left, right) => left.path.localeCompare(right.path));
  }, [props.models]);

  return (
    <Modal
      open={props.open}
      title="LoRA 适配器"
      footer={null}
      width={680}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <AdapterModels>共 {adapters.length} 个已配对适配器，点击模型加载表单中的 LoRA 选择可使用。</AdapterModels>
      {adapters.length > 0 ? (
        <AdapterList aria-label="LoRA 适配器列表">
          {adapters.map((adapter) => (
            <AdapterItem key={adapter.path}>
              <AdapterPath>{adapter.path}</AdapterPath>
              <AdapterModels>兼容模型：{adapter.models.join('、')}</AdapterModels>
            </AdapterItem>
          ))}
        </AdapterList>
      ) : (
        <AdapterEmpty>当前扫描结果中没有已配对的 LoRA 适配器。</AdapterEmpty>
      )}
    </Modal>
  );
}
