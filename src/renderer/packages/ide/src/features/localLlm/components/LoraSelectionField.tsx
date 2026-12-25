/**
 * LoRA 适配器选择：逐项勾选并支持可选缩放系数。
 *
 * 只列出模型配对资源里已声明的适配器，避免向引擎提交未配对的路径。
 */
import { Checkbox, InputNumber } from 'antd';
import styled from 'styled-components';
import type { ReactElement } from 'react';
import type { LocalLlmLoraSelection } from '../../../../../../../shared/localLlm/contracts';
import { useLocalLlmT } from '../i18n/useLocalLlmT';
import { Field, FieldHint, FieldLabel } from './PresetField';

// 单个 LoRA 选择行
const LoraRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  color: var(--void-fg-1);
  font-size: var(--void-font-size-sm);
`;

// LoRA 文件名文本
const LoraFileText = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// LoRA 选择字段属性
interface LoraSelectionFieldProps {
  // 可选的 LoRA 文件相对路径
  files: readonly string[];
  // 当前选中的 LoRA 与缩放系数
  value: readonly LocalLlmLoraSelection[];
  // 更新选择结果
  onChange: (value: LocalLlmLoraSelection[]) => void;
}

// LoRA 多选字段
export function LoraSelectionField(props: LoraSelectionFieldProps): ReactElement | null {
  const t = useLocalLlmT();
  if (props.files.length === 0) {
    return null;
  }
  return (
    <Field>
      <FieldLabel>{t('llm.LoRA 适配器')}</FieldLabel>
      {props.files.map((file) => {
        const selected = props.value.find((item) => item.file === file);
        return (
          <LoraRow key={file}>
            <Checkbox
              checked={Boolean(selected)}
              aria-label={t('llm.启用 LoRA {{p0}}', { p0: file })}
              onChange={(event) => {
                if (event.target.checked) {
                  props.onChange([...props.value, { file }]);
                } else {
                  props.onChange(props.value.filter((item) => item.file !== file));
                }
              }}
            />
            <LoraFileText title={file}>{file}</LoraFileText>
            <InputNumber
              size="small"
              min={-10}
              max={10}
              step={0.1}
              precision={2}
              placeholder="1"
              disabled={!selected}
              aria-label={t('llm.LoRA 缩放 {{p0}}', { p0: file })}
              value={selected?.scale ?? null}
              onChange={(scale) => {
                props.onChange(
                  props.value.map((item) =>
                    item.file === file
                      ? {
                          file: item.file,
                          ...(typeof scale === 'number' ? { scale } : {}),
                        }
                      : item,
                  ),
                );
              }}
            />
          </LoraRow>
        );
      })}
      <FieldHint>{t('llm.勾选后随加载预设发送；缩放留空时使用默认值。')}</FieldHint>
    </Field>
  );
}
