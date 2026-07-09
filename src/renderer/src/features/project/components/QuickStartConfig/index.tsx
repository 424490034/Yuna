import { Tooltip } from 'antd';
import React, { useCallback, useState } from 'react';
import { IconPack } from '../../../../components/Icon';
import { Config } from '@icon-park/react';
import { Color } from '../../../../styles/Color';
import { ProjectModel } from '../../../../../../main/utils/nodeServer/types/project/basicsTypes';
import {
  QuickStartConfigDrawer,
  QuickStartConfigFormValues,
} from './QuickStartConfigDrawer';
import { useEditProjectQuickStartConfig } from '../../apis/project';
import { useMessage } from '../../../../hooks/useMessage';

type QuickStartConfigProps = {
  projectModel: ProjectModel;
  onRefreshPage: () => void;
};

export const QuickStartConfig = ({
  projectModel,
  onRefreshPage,
}: QuickStartConfigProps) => {
  const [{ loading }, submit] = useEditProjectQuickStartConfig();

  const { success } = useMessage();

  const [open, setOpen] = useState(false);

  const handleOpenConfigDrawer = useCallback(() => {
    setOpen(true);
  }, []);

  const handleClose = useCallback(() => {
    setOpen(false);
  }, []);

  const handleSubmit = useCallback(
    async (formValues: QuickStartConfigFormValues) => {
      await submit({
        data: {
          id: projectModel.id,
          quickStartList: formValues.quickStartList,
        },
      });

      success('修改成功');
      setOpen(false);

      onRefreshPage();
    },
    [onRefreshPage, projectModel.id, submit, success]
  );

  return (
    <>
      <Tooltip title="快捷启动配置">
        <span className="cursor-pointer" onClick={handleOpenConfigDrawer}>
          <IconPack
            Comp={Config}
            theme="filled"
            size="20"
            color={Color.TextPrimary}
          />
        </span>
      </Tooltip>
      <QuickStartConfigDrawer
        open={open}
        onClose={handleClose}
        projectModel={projectModel}
        onSubmit={handleSubmit}
        loading={loading}
      />
    </>
  );
};
