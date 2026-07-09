import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ProjectModel } from '../../../../../../../main/utils/nodeServer/types/project/basicsTypes';
import { Drawer } from '../../../../../components/Drawer';
import { BasicsConfig } from '../../../pages/OverviewPage/components/board/components/CreateProject/components/NewProject/BasicsConfig';
import {
  ProjectFolderFormName,
  ProjectFolderFormValues,
} from '../../../pages/OverviewPage/components/board/components/CreateProject/components/ProjectFolder/consts/form';
import { useGetLocalProjectInfo } from '../../../apis/project';
import { ProjectTypeKeys } from '../../../../../consts/projectType/projectType';
import { PackageJson } from '../../../../../types';
import {
  NewProjectBasicsConfigFormName,
  NewProjectBasicsConfigFormValues,
} from '../../../pages/OverviewPage/components/board/components/CreateProject/components/NewProject/consts/form';
import { Color } from '../../../../../styles/Color';
import { Form } from '../../../../../components/Form';

type ProjectEditDrawerProps = {
  projectModel: ProjectModel;
  open: boolean;
  onClose: () => void;
  loading: boolean;
  onEditProject: (formValues: NewProjectBasicsConfigFormValues) => void;
};

export const ProjectEditDrawer = ({
  projectModel,
  open,
  onClose,
  loading,
  onEditProject,
}: ProjectEditDrawerProps) => {
  const [form] = Form.useForm();

  const [{ loading: getLocalLoading }, getLocalInfoFetch] =
    useGetLocalProjectInfo();

  const [projectType, setProjectType] = useState<ProjectTypeKeys>();

  const [packageInfo, setPackageInfo] = useState<PackageJson>();

  const handleGenerateInitialValues = useCallback(
    (projectType: ProjectTypeKeys) => {
      const data = {
        ...projectModel,
        [NewProjectBasicsConfigFormName.ProjectName]: projectModel.projectName,
        [NewProjectBasicsConfigFormName.ProjectPath]:
          projectModel.projectPath as string,
        [NewProjectBasicsConfigFormName.ProjectType]:
          projectType as ProjectTypeKeys,
        [NewProjectBasicsConfigFormName.CustomOrders]:
          projectModel.customOrders,
        [NewProjectBasicsConfigFormName.WebInitStart]:
          projectModel.webInitStart,
        [NewProjectBasicsConfigFormName.WebInitBuild]:
          projectModel.webInitBuild,
        [NewProjectBasicsConfigFormName.WebInitInstall]:
          projectModel.webInitInstall,
        [NewProjectBasicsConfigFormName.WebInitInstallType]:
          projectModel.installType,
        [NewProjectBasicsConfigFormName.WebProjectType]:
          projectModel.webProjectType,
        [NewProjectBasicsConfigFormName.IsTray]: !!projectModel.isTray,
      };

      form.setFieldsValue(data);
    },
    [form, projectModel],
  );

  const handleInitProjectData = useCallback(async () => {
    const { data: info } = await getLocalInfoFetch({
      data: {
        localPath: projectModel.projectLocalPath,
      },
    });

    if (info.packageScripts) setPackageInfo(info.packageScripts);

    setProjectType(info.projectType);

    handleGenerateInitialValues(info.projectType as ProjectTypeKeys);
  }, [
    getLocalInfoFetch,
    handleGenerateInitialValues,
    projectModel.projectLocalPath,
  ]);

  useEffect(() => {
    if (open) {
      handleInitProjectData();
    } else {
      form.resetFields();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const localProjectFormValues = useMemo((): ProjectFolderFormValues => {
    return {
      [ProjectFolderFormName.LocalRemoteAddress]: projectModel.projectLocalPath,
    };
  }, [projectModel.projectLocalPath]);

  const handleEditProject = useCallback(
    (formValues: NewProjectBasicsConfigFormValues) => {
      const formData = {
        ...formValues,

        installType:
          formValues[NewProjectBasicsConfigFormName.WebInitInstallType],
      };

      onEditProject(formData);
    },
    [onEditProject],
  );

  return (
    <Drawer
      title="项目编辑"
      open={open}
      onClose={onClose}
      size={450}
      destroyOnHidden
      zIndex={open ? 1000 : undefined}
    >
      <BasicsConfig
        loading={loading || getLocalLoading}
        remotePullFormValues={localProjectFormValues as ProjectFolderFormValues}
        packageInfo={packageInfo}
        projectType={projectType}
        onCreateProject={handleEditProject}
        formControl={form}
        colSpan={24}
        labelColor={Color.TextColor}
        isEdit
      />
    </Drawer>
  );
};
