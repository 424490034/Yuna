/**
 * @name 获取对应项目的项目类型
 */

import path from 'path';
import { isExistFile, isStatFolder } from '../../../node/utils';
import { ProjectTypeKeys } from '../../../../../renderer/src/consts/projectType/projectType';

type ReturnResult = {
  result: boolean;
  type: ProjectTypeKeys;
};

function isWebProject(projectPath: string): ReturnResult {
  // desc 检查是否存在常见的前端文件或目录
  const webFiles = ['package.json'];
  return {
    result: webFiles.every((file) => isExistFile(path.join(projectPath, file))),
    type: ProjectTypeKeys.Web,
  };
}

function isJavaProject(projectPath: string): ReturnResult {
  // desc 检查是否存在常见的前端文件或目录
  const javaFiles = ['pom.xml', 'src'];
  return {
    result: javaFiles.every((file) =>
      isExistFile(path.join(projectPath, file))
    ),
    type: ProjectTypeKeys.Java,
  };
}

function isPythonProject(projectPath: string): ReturnResult {
  // desc 检查是否存在常见的前端文件或目录
  const pythonFiles = ['requirements.txt', 'src'];
  return {
    result: pythonFiles.every((file) =>
      isExistFile(path.join(projectPath, file))
    ),
    type: ProjectTypeKeys.Python,
  };
}

function isReactNativeProject(projectPath: string): ReturnResult {
  // desc 检查是否存在 React Native 项目的标志文件等
  const reactNativeFiles = ['package.json', 'index.js'];

  // desc 检查是否存在 React Native 项目的 android 和 ios 目录
  const androidPath = path.join(projectPath, 'android');

  const iosPath = path.join(projectPath, 'ios');

  return {
    result:
      reactNativeFiles.every((file) =>
        isExistFile(path.join(projectPath, file))
      ) &&
      isExistFile(androidPath) &&
      isStatFolder(androidPath) &&
      isExistFile(iosPath) &&
      isStatFolder(iosPath),
    type: ProjectTypeKeys.ReactNative,
  };
}

function isGoProject(projectPath: string): ReturnResult {
  // desc 检查是否存在 Go 项目的标志文件等
  const goFiles = ['main.go', 'go.mod', 'go.sum'];
  return {
    result: goFiles.every((file) => isExistFile(path.join(projectPath, file))),
    type: ProjectTypeKeys.Go,
  };
}

function isFlutterProject(projectPath: string): ReturnResult {
  // desc 检查是否存在 Flutter 项目的标志文件等
  const flutterFiles = ['pubspec.yaml', 'lib'];
  return {
    result: flutterFiles.every((file) =>
      isExistFile(path.join(projectPath, file))
    ),
    type: ProjectTypeKeys.Flutter,
  };
}

export function getProjectType(localPath: string): ProjectTypeKeys | undefined {
  const verifyArrrys = [
    isWebProject,
    isJavaProject,
    isPythonProject,
    isGoProject,
    isFlutterProject,
    // desc 细分项目放下面
    isReactNativeProject,
  ];

  return verifyArrrys.reduce((oldType, verifyFunc) => {
    const { result, type } = verifyFunc(localPath);

    return result ? type : oldType;
  }, '' as ProjectTypeKeys);
}
