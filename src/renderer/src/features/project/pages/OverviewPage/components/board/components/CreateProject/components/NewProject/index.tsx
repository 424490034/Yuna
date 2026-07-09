import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { Steps } from 'antd';
import { NewProjectStepsOptions } from './consts/steps';
import { Color } from '../../../../../../../../../../styles/Color';
import GitUrlParse from 'git-url-parse';
import { RemotePull } from './RemotePull';
import {
  NewProjectBasicsConfigFormName,
  NewProjectBasicsConfigFormValues,
  NewProjectFormName,
  NewProjectFormValues,
} from './consts/form';
import { BasicsConfig } from './BasicsConfig';
import {
  useCreateProject,
  useGetCreateProjectInfo,
} from '../../../../../../../../apis/project';
import { PackageJson } from '../../../../../../../../../../types';
import { ProjectTypeKeys } from '../../../../../../../../../../consts/projectType/projectType';
import { useMessage } from '../../../../../../../../../../hooks/useMessage';
import { CreateResultCard } from '../CreateResultCard';
import { useProjectTabConfigContext } from '../../../../../../../../providers/useTabConfig';
import { OverviewTabKeys } from '../../../../../../../../consts/tab';
import { useBasicsStatConfigContext } from '../../../../../../../../providers/useBasicsStatConfig';
import { useUserTerminalConfigContext } from '../../../../../../../../../../providers/userTerminalConfig';
import { useDispatch } from 'react-redux';
import {
  InitInstallOrderDict,
  InstallNodeModulesTypeKeys,
} from '../../../../../../../../../../consts/projectType/installType';

export const NewProject = () => {
  const dispatch = useDispatch();

  const { addTerminal } = useUserTerminalConfigContext();

  const { onReFetchBasicsStat } = useBasicsStatConfigContext();

  const { updateOverviewTabKey } = useProjectTabConfigContext();

  const [{ data: projectInfo }, getCreateProjectInfo] =
    useGetCreateProjectInfo();

  const [{ loading: createLoading }, createProjectFetch] = useCreateProject();

  const [stepCurrent, setStepCurrent] = useState(0);

  const { success } = useMessage();

  // info web项目专属字段
  const [packageInfo, setPackageInfo] = useState<PackageJson>();

  const [projectType, setProjectType] = useState<ProjectTypeKeys>();

  const [remotePullFormValues, setRemotePullFormValues] =
    useState<NewProjectFormValues>();

  const handleRemotePullFormValues = useCallback(
    async (data: NewProjectFormValues) => {
      setRemotePullFormValues(data);

      const { data: info } = await getCreateProjectInfo({
        data: {
          gitPath: data[NewProjectFormName.RemoteRepoAddress],
          localPath: data[NewProjectFormName.LocalRemoteAddress],
        },
      });

      if (info.packageScripts) setPackageInfo(info.packageScripts);

      setProjectType(info.projectType);

      setTimeout(() => {
        setStepCurrent(1);
      });

      if (info) {
        return info || projectInfo;
      }
    },
    [getCreateProjectInfo, projectInfo]
  );

  const handleCreateProject = useCallback(
    async (formValues: NewProjectBasicsConfigFormValues) => {
      const gitPath = (remotePullFormValues as NewProjectFormValues)[
        NewProjectFormName.RemoteRepoAddress
      ];

      const projectLocalPath = (remotePullFormValues as NewProjectFormValues)[
        NewProjectFormName.LocalRemoteAddress
      ];

      const gitData = GitUrlParse(gitPath);

      await createProjectFetch({
        data: {
          ...formValues,
          installType:
            formValues[NewProjectBasicsConfigFormName.WebInitInstallType],
          gitServePath: (remotePullFormValues as NewProjectFormValues)[
            NewProjectFormName.RemoteRepoAddress
          ],
          projectLocalPath: `${
            (remotePullFormValues as NewProjectFormValues)[
              NewProjectFormName.LocalRemoteAddress
            ]
          }/${gitData.name}`,
        },
      });

      if (
        formValues[NewProjectBasicsConfigFormName.WebInitInstall] &&
        gitPath &&
        projectLocalPath
      ) {
        const projectPath = `${projectLocalPath}\\${gitData.name}`;

        const npmType =
          formValues?.[NewProjectBasicsConfigFormName.WebInitInstallType] ??
          InstallNodeModulesTypeKeys.Npm;

        addTerminal({
          order: InitInstallOrderDict[npmType],
          projectName: `默认环境安装`,
          projectPath,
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
      onReFetchBasicsStat,
      remotePullFormValues,
      success,
    ]
  );

  const handleGoBack = useCallback(() => {
    updateOverviewTabKey(OverviewTabKeys.DataBoard);
  }, [updateOverviewTabKey]);

  const handleReset = useCallback(() => {
    setStepCurrent(0);
    setRemotePullFormValues({} as NewProjectFormValues);
  }, []);

  return (
    <Wrapper id="new-project">
      <Steps
        className="new-project-steps"
        current={stepCurrent}
        items={NewProjectStepsOptions}
      />
      {stepCurrent === 0 && (
        <RemotePull
          formValues={remotePullFormValues}
          handleRemotePullFormValues={handleRemotePullFormValues}
        />
      )}
      {stepCurrent === 1 && (
        <BasicsConfig
          loading={createLoading}
          remotePullFormValues={remotePullFormValues as NewProjectFormValues}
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
