import React, { useCallback, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { Button, Space, Switch, Tooltip } from 'antd';
import { InfoCircleOutlined } from '@ant-design/icons';
import { ShortcutInput } from '../../../../../components/Form/ShortcutInput';
import {
  useSystemShortcutAppAdd,
  useSystemShortcutAppDetail,
  useSystemShortcutAppEdit,
} from '../../../../../apis/shortcut';
import { useMessage } from '../../../../../hooks/useMessage';
import { ShortcutSourceType } from '../../../../../../../main/utils/nodeServer/types/desktopLnk/ShortcutSql';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { VideoDesktopColor } from '../../../styles/videoDesktopColor';
import { useWallpaperShortcutDraft } from './WallpaperShortcutDraftContext';
import {
  ConfigItem,
  ShortcutControl,
  ShortcutErrorWrapper,
  ShortcutName,
} from './Styles';

// info 壁纸全局快捷键配置行 Props
type ShortcutConfigRowProps = {
  // info 快捷键标识
  shortcutKey: string;
  // info 显示名称
  name: string;
  // info 功能描述
  desc?: string;
};

// info 壁纸全局快捷键配置行
export const ShortcutConfigRow: React.FC<ShortcutConfigRowProps> = ({
  shortcutKey,
  name,
  desc,
}) => {
  const { success, info: infoMessage } = useMessage();

  // info 快捷键草稿收集上下文
  const { register } = useWallpaperShortcutDraft();

  // info 查询快捷键配置
  const [{ data: info }, freshInfo] = useSystemShortcutAppDetail(shortcutKey);

  // info 编辑快捷键配置
  const [{ loading: editLoading }, editFetch] = useSystemShortcutAppEdit();

  // info 新增快捷键配置
  const [, addShortcutFetch] = useSystemShortcutAppAdd();

  // info 待保存的快捷键组合
  const [draftShortcut, setDraftShortcut] = useState<string | undefined>();

  // info 当前生效的快捷键组合
  const shortcutValue = useMemo(() => {
    return draftShortcut ?? info?.shortcut ?? '';
  }, [draftShortcut, info?.shortcut]);

  // info 功能启用状态
  const switchOpen = !!info?.open;

  // info 全局注册状态
  const globalOpen = !!info?.global;

  // info 快捷键注册失败标记
  const registerFailed = !!info?.id && info?.registerStatus === 0;

  // info 刷新快捷键配置
  const refreshShortcut = useCallback(async () => {
    await freshInfo({ data: { name: shortcutKey } });
  }, [freshInfo, shortcutKey]);

  // info 保存快捷键；silent 为 true 时不弹成功提示（草稿批量提交场景）
  const handleSubmit = useCallback(
    async (silent?: boolean) => {
      const value = shortcutValue;

      // info 快捷键未变更时无需提交
      if (info?.shortcut === value) {
        setDraftShortcut(undefined);
        return;
      }

      if (info?.id) {
        await editFetch({
          data: {
            id: info.id,
            open: value ? 1 : 0,
            shortcut: value,
          },
        });
      } else if (value) {
        await addShortcutFetch({
          data: {
            name: shortcutKey,
            type: ShortcutSourceType.YuanPlatform,
            shortcut: value,
            global: 1,
            open: 1,
            registerStatus: 2,
            autoStart: 0,
            autoStartCount: 1,
          },
        });
      }

      setDraftShortcut(undefined);
      await refreshShortcut();

      // info 批量提交时跳过成功提示，避免多行提示噪声
      if (!silent) {
        success('保存成功');
      }
    },
    [
      addShortcutFetch,
      editFetch,
      info?.id,
      info?.shortcut,
      refreshShortcut,
      shortcutKey,
      shortcutValue,
      success,
    ],
  );

  // info 手动保存快捷键
  const handleSaveClick = useCallback(() => {
    void handleSubmit();
  }, [handleSubmit]);

  // info 存在草稿时注册到统一提交器，底部保存/应用时顺带提交
  useEffect(() => {
    if (draftShortcut === undefined) {
      return undefined;
    }

    return register(() => handleSubmit(true));
  }, [draftShortcut, handleSubmit, register]);

  // info 切换功能启用状态
  const handleSwitchChange = useCallback(
    async (checked: boolean) => {
      // info 未配置快捷键时不允许启用
      if (!info?.id || !info.shortcut) {
        infoMessage('请先配置快捷键~');
        return;
      }

      await editFetch({
        data: {
          id: info.id,
          open: +checked,
        },
      });

      await refreshShortcut();

      // info 非全局快捷键需重启后生效
      if (!checked && info.global === 0) {
        success('修改成功, 非全局快捷键需软件重启后生效!');
      }
    },
    [editFetch, info, infoMessage, refreshShortcut, success],
  );

  // info 切换全局注册状态
  const handleGlobalChange = useCallback(
    async (checked: boolean) => {
      if (!info?.id) {
        infoMessage('请先配置快捷键~');
        return;
      }

      await editFetch({
        data: {
          id: info.id,
          global: +checked,
        },
      });

      await refreshShortcut();

      // info 非全局快捷键需重启后生效
      if (!checked) {
        success('修改成功, 非全局快捷键需软件重启后生效!');
      }
    },
    [editFetch, info?.id, infoMessage, refreshShortcut, success],
  );

  return (
    <ConfigItem>
      <ShortcutName>
        <span className="name">{name}</span>
        <span className="desc">{desc}</span>
      </ShortcutName>
      <ShortcutControl>
        <ShortcutCompact>
          <ThemedShortcutInput
            value={shortcutValue}
            onChange={(newValue: string) => setDraftShortcut(newValue)}
          />
          <Tooltip title="保存快捷键(为空时移除)">
            <Button
              type="primary"
              loading={editLoading}
              onClick={handleSaveClick}
            >
              保存
            </Button>
          </Tooltip>
          {registerFailed && (
            <ShortcutErrorWrapper>
              <Tooltip title="快捷键注册失败(快捷键冲突或已被注册)">
                <InfoCircleOutlined style={{ color: Color.Error }} />
              </Tooltip>
            </ShortcutErrorWrapper>
          )}
        </ShortcutCompact>
        <Tooltip title="功能启用后软件启动时会自动注册该快捷键">
          <Switch
            size="small"
            loading={editLoading}
            checked={switchOpen}
            checkedChildren="启用"
            unCheckedChildren="停用"
            onChange={handleSwitchChange}
          />
        </Tooltip>
        <Tooltip title="全局快捷键: 软件最小化时也可触发">
          <Switch
            size="small"
            loading={editLoading}
            checked={globalOpen}
            checkedChildren="全局"
            unCheckedChildren="应用内"
            onChange={handleGlobalChange}
          />
        </Tooltip>
      </ShortcutControl>
    </ConfigItem>
  );
};

// info 快捷键输入框与保存按钮的紧凑容器
const ShortcutCompact = styled(Space.Compact)`
  align-items: center;
`;

// info 壁纸主题下的快捷键录入输入框
const ThemedShortcutInput = styled(ShortcutInput)`
  margin: 0 !important;
  height: 32px !important;
  width: 200px;
  padding: 0 10px !important;
  background: rgba(255, 255, 255, 0.06) !important;
  color: ${VideoDesktopColor.TitleColor} !important;
  border-bottom: 1px solid ${VideoDesktopColor.LocalBorder} !important;
  font-size: ${FontSize.Small};

  &:hover {
    background: rgba(255, 255, 255, 0.1) !important;
  }

  &:focus {
    border-bottom: 1px solid ${VideoDesktopColor.IconPrimary} !important;
  }

  &::placeholder {
    color: rgba(255, 255, 255, 0.45) !important;
  }
`;
