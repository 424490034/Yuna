import { Tooltip } from 'antd';
import React, { useCallback, useState } from 'react';
import { IconPack } from '../../../../components/Icon';
import { FileEditing } from '@icon-park/react';
import { Color } from '../../../../styles/Color';
import { ProjectModel } from '../../../../../../main/utils/nodeServer/types/project/basicsTypes';
import { ProjectEditDrawer } from './ProjectEditDrawer';
import { NewProjectBasicsConfigFormValues } from '../../pages/OverviewPage/components/board/components/CreateProject/components/NewProject/consts/form';
import { useEditProject } from '../../apis/project';
import { useMessage } from '../../../../hooks/useMessage';

type ProjectEditCardProps = {
  projectModel: ProjectModel;
  onRefreshPage: () => void;
};

export const ProjectEditCard = ({
  projectModel,
  onRefreshPage,
}: ProjectEditCardProps) => {
  const [open, setOpen] = useState(false);

  const { success } = useMessage();

  const [{ loading }, editFetch] = useEditProject();

  const handleEditProject = useCallback(
    async (formValues: NewProjectBasicsConfigFormValues) => {
      await editFetch({
        data: {
          id: projectModel.id,
          projectData: formValues,
        },
      });

      success('修改成功');
      setOpen(false);
      onRefreshPage();
    },
    [editFetch, onRefreshPage, projectModel.id, success]
  );

  return (
    <>
      <ProjectEditDrawer
        onClose={() => setOpen(false)}
        open={open}
        projectModel={projectModel}
        loading={loading}
        onEditProject={handleEditProject}
      />
      <Tooltip title="编辑">
        <span className="cursor-pointer" onClick={() => setOpen(true)}>
          <IconPack
            Comp={FileEditing}
            theme="filled"
            size="20"
            color={Color.TextPrimary}
          />
        </span>
      </Tooltip>
    </>
  );
};
