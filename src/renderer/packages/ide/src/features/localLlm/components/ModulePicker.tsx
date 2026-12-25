/**
 * 模块来源选择器：提供文件夹与文件两个图标按钮。
 *
 * 异步选择或校验期间显示 loading 并同时禁用两个按钮，防止重复触发。
 */
import { Button } from 'antd';
import { FileOutlined, FolderOpenOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import type { ReactElement } from 'react';
import type { LocalLlmAction } from '../hooks/useLocalLlmController';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 选择器外层布局
const PickerGroup = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 6px;
`;

// 模块来源选择器属性
interface ModulePickerProps {
  // 当前进行中的动作集合
  pending: ReadonlySet<LocalLlmAction>;
  // 当前是否允许选择模块
  canSelect: boolean;
  // 选择文件夹
  onSelectFolder: () => void | Promise<void>;
  // 选择文件
  onSelectFile: () => void | Promise<void>;
  // 按钮尺寸
  size?: 'small' | 'middle' | 'large';
}

// 模块来源选择器
export function ModulePicker({
  pending,
  canSelect,
  onSelectFolder,
  onSelectFile,
  size = 'middle',
}: ModulePickerProps): ReactElement {
  const t = useLocalLlmT();
  // 文件夹选择是否进行中
  const folderBusy = pending.has('selectFolder');
  // 文件选择是否进行中
  const fileBusy = pending.has('selectFile');
  // 任一路径进行中时都禁用，避免并发打开两个原生选择框
  const blocked = !canSelect || folderBusy || fileBusy;

  return (
    <PickerGroup role="group" aria-label={t('llm.选择本地模型模块')}>
      <Button
        type="text"
        shape="circle"
        size={size}
        icon={<FolderOpenOutlined />}
        title={t('llm.选择模块文件夹')}
        aria-label={t('llm.选择模块文件夹')}
        loading={folderBusy}
        disabled={blocked}
        onClick={() => {
          void onSelectFolder();
        }}
      />
      <Button
        type="text"
        shape="circle"
        size={size}
        icon={<FileOutlined />}
        title={t('llm.选择模块文件')}
        aria-label={t('llm.选择模块文件')}
        loading={fileBusy}
        disabled={blocked}
        onClick={() => {
          void onSelectFile();
        }}
      />
    </PickerGroup>
  );
}
