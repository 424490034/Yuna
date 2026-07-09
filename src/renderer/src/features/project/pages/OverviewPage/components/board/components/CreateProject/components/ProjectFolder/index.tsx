import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../../../../../../styles/Color';
import { Steps } from 'antd';
import { NewProjectStepsOptions } from '../NewProject/consts/steps';
import { ProjectFolderFormName, ProjectFolderFormValues } from './consts/form';
import { LocalProjectForm } from './LocalProjectForm';
import {
  useCreateProject,
  useGetLocalProjectInfo,
} from '../../../../../../../../apis/project';
import { ProjectTypeKeys } from '../../../../../../../../../../consts/projectType/projectType';
import { PackageJson } from '../../../../../../../../../../types';
import { BasicsConfig } from '../NewProject/BasicsConfig';
import {
  NewProjectBasicsConfigFormName,
  NewProjectBasicsConfigFormValues,
} from '../NewProject/consts/form';
import { useMessage } from '../../../../../../../../../../hooks/useMessage';
import { useBasicsStatConfigContext } from '../../../../../../../../providers/useBasicsStatConfig';
import { CreateResultCard } from '../CreateResultCard';
import { useProjectTabConfigContext } from '../../../../../../../../providers/useTabConfig';
import { OverviewTabKeys } from '../../../../../../../../consts/tab';
import { useUserTerminalConfigContext } from '../../../../../../../../../../providers/userTerminalConfig';
import { useDispatch } from 'react-redux';
import {
  InitInstallOrderDict,
  InstallNodeModulesTypeKeys,
} from '../../../../../../../../../../consts/projectType/installType';

export const ProjectFolder = () => {
  const dispatch = useDispatch();

  const { addTerminal } = useUserTerminalConfigContext();

  const { onReFetchBasicsStat } = useBasicsStatConfigContext();

  const { updateOverviewTabKey } = useProjectTabConfigContext();

  const [{ loading: getLocalLoading }, getLocalInfoFetch] =
    useGetLocalProjectInfo();

  const { success } = useMessage();

  const [{ loading: createLoading }, createProjectFetch] = useCreateProject();

  const [stepCurrent, setStepCurrent] = useState(0);

  const [localProjectFormValues, setLocalProjectFormValues] =
    useState<ProjectFolderFormValues>();

  const [projectType, setProjectType] = useState<ProjectTypeKeys>();

  const [packageInfo, setPackageInfo] = useState<PackageJson>();

  const handleLocalProjectFormValues = useCallback(
    async (formValues: ProjectFolderFormValues) => {
      const { data: info } = await getLocalInfoFetch({
        data: {
          localPath: formValues[ProjectFolderFormName.LocalRemoteAddress],
        },
      });

      if (info.packageScripts) setPackageInfo(info.packageScripts);

      setProjectType(info.projectType);

      setLocalProjectFormValues(formValues);

      setStepCurrent(1);
    },
    [getLocalInfoFetch]
  );

  const handleCreateProject = useCallback(
    async (formValues: NewProjectBasicsConfigFormValues) => {
      const projectLocalPath = (
        localProjectFormValues as ProjectFolderFormValues
      )[ProjectFolderFormName.LocalRemoteAddress];

      await createProjectFetch({
        data: {
          ...formValues,
          projectLocalPath: (localProjectFormValues as ProjectFolderFormValues)[
            ProjectFolderFormName.LocalRemoteAddress
          ],
          installType:
            formValues[NewProjectBasicsConfigFormName.WebInitInstallType],
        },
      });

      if (
        formValues[NewProjectBasicsConfigFormName.WebInitInstall] &&
        projectLocalPath
      ) {
        const npmType =
          formValues?.[NewProjectBasicsConfigFormName.WebInitInstallType] ??
          InstallNodeModulesTypeKeys.Npm;

        addTerminal({
          order: InitInstallOrderDict[npmType],
          projectName: `默认环境安装`,
          projectPath: projectLocalPath,
          autoExec: true,
        });

        success('创建成功并开始默认构建(请前往软件内终端查看详情)');
        setStepCurrent(2);
        onReFetchBasicsStat();

        dispatch({
          type: 'TERMINAL',
          payload: 'mxmz',
        });
      } else {
        success('创建成功');
        setStepCurrent(2);
        onReFetchBasicsStat();
      }
    },
    [
      addTerminal,
      createProjectFetch,
      dispatch,
      localProjectFormValues,
      onReFetchBasicsStat,
      success,
    ]
  );

  const handleGoBack = useCallback(() => {
    updateOverviewTabKey(OverviewTabKeys.DataBoard);
  }, [updateOverviewTabKey]);

  const handleReset = useCallback(() => {
    setStepCurrent(0);
    setLocalProjectFormValues({} as ProjectFolderFormValues);
  }, []);
  return (
    <Wrapper id="new-project">
      <Steps
        className="new-project-steps"
        current={stepCurrent}
        items={NewProjectStepsOptions}
      />

      {stepCurrent === 0 && (
        <LocalProjectForm
          loading={getLocalLoading}
          initialValues={localProjectFormValues}
          onLocalProjectFormValues={handleLocalProjectFormValues}
        />
      )}
      {stepCurrent === 1 && (
        <BasicsConfig
          loading={createLoading}
          remotePullFormValues={
            localProjectFormValues as ProjectFolderFormValues
          }
          handleBack={() => setStepCurrent(0)}
          packageInfo={packageInfo}
          projectType={projectType}
          onCreateProject={handleCreateProject}
        />
      )}
      {stepCurrent === 2 && (
        <CreateResultCard onReset={handleReset} goBack={handleGoBack} />
      )}
    </Wrapper>
  );
};

const Wrapper = styled.div`
  position: relative;
  z-index: 5;

  &#new-project .ant-steps-icon {
    color: ${Color.White};
    transition: all 0.5s;
  }

  &#new-project .ant-steps-item-title {
    color: ${Color.White};
    transition: all 0.5s;
    &::after {
      transition: all 0.5s;
      background-color: ${Color.White};
    }
  }

  &#new-project .ant-steps-item-container:hover {
    color: ${Color.Primary};
    transition: all 0.5s;
    &::after {
      transition: all 0.5s;
      background-color: ${Color.Primary};
    }
    .ant-steps-icon {
      color: ${Color.Primary};
    }
    .ant-steps-item-title {
      color: ${Color.Primary};
      &::after {
        background-color: ${Color.Primary};
      }
    }
  }

  &#new-project .ant-steps-item-active .ant-steps-item-title,
  &#new-project .ant-steps-item-finish .ant-steps-item-title,
  &#new-project .ant-steps-item-active .ant-steps-icon,
  &#new-project .ant-steps-item-finish .ant-steps-icon {
    color: ${Color.Primary};
    &::after {
      background-color: ${Color.Primary};
    }
    .ant-steps-icon {
      color: ${Color.Primary};
    }
  }
`;
