import { FormInstance } from 'antd';
import React from 'react';
import { WebProjectType } from './WebProjectType';
import { WebInitStart } from './WebInitStart';
import { WebInitBuild } from './WebInitBuild';
import { TabOption } from '../../../../../../../../../../../../types';
import { WebInitInstall } from './WebInitInstall';

type WebProjectGroupProps = {
  form: FormInstance;
  packageScriptOptions: TabOption<string>[];
  colSpan?: number;
  isEdit?: boolean;
};

export const WebProjectGroup = ({
  form,
  packageScriptOptions,
  colSpan,
  isEdit,
}: WebProjectGroupProps) => {
  return (
    <>
      <WebProjectType form={form} colSpan={colSpan} />
      <WebInitStart
        form={form}
        colSpan={colSpan}
        options={packageScriptOptions}
      />
      <WebInitBuild
        form={form}
        colSpan={colSpan}
        options={packageScriptOptions}
      />
      <WebInitInstall form={form} colSpan={colSpan} isEdit={isEdit} />
    </>
  );
};
