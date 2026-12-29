!include "LogicLib.nsh"

!ifndef nsProcess::FindProcess
  !include "nsProcess.nsh"
!endif

!ifndef BUILD_UNINSTALLER
Var /GLOBAL yuanRollbackDir
Var /GLOBAL yuanLegacyCurrentUserDir
Var /GLOBAL yuanLegacyMachineDir
!endif

!macro yuanCheckProductInstallDir FUNCTION_NAME
Function ${FUNCTION_NAME}
    Exch $R5
    StrCpy $R4 0

    ${if} $R5 == ""
        Goto _yuan_check_product_done
    ${endIf}

    IfFileExists "$R5\yuan.exe" 0 +2
    Goto _yuan_check_product_valid
    IfFileExists "$R5\yuna.exe" 0 _yuan_check_product_done
    _yuan_check_product_valid:
    IfFileExists "$R5\resources\app.asar" 0 _yuan_check_product_done
    IfFileExists "$R5\resources\assets\icon.ico" 0 _yuan_check_product_done
        StrCpy $R4 1

    _yuan_check_product_done:
        Pop $R5
FunctionEnd
!macroend

!ifndef BUILD_UNINSTALLER
!insertmacro yuanCheckProductInstallDir YuanCheckProductInstallDir

; 判断目录是否为空：返回 1 表示空或目录不存在，0 表示非空。
; 不能用 IfFileExists "$dir\*.*" 判空：FindFirstFile 会命中 "." 和 ".."，
; 任何已存在的空目录都会被当成非空，继而被当作旧安装去做完整性校验而失败。
Function YuanIsDirectoryEmpty
    Exch $R5
    Push $R6
    Push $R7
    Push $R8
    StrCpy $R6 1
    FindFirst $R7 $R8 "$R5\*.*"
    _yuan_is_empty_loop:
        StrCmp $R8 "" _yuan_is_empty_done
        StrCmp $R8 "." _yuan_is_empty_next
        StrCmp $R8 ".." _yuan_is_empty_next
        StrCpy $R6 0
        Goto _yuan_is_empty_done
    _yuan_is_empty_next:
        FindNext $R7 $R8
        Goto _yuan_is_empty_loop
    _yuan_is_empty_done:
        FindClose $R7
        StrCpy $R5 $R6
        Pop $R8
        Pop $R7
        Pop $R6
        Exch $R5
FunctionEnd
!else
!insertmacro yuanCheckProductInstallDir un.YuanCheckProductInstallDir
!endif

; 仅删除 ProgID 中归属于 Yuna 的菜单与图标键，保留其他程序共享的部分
!macro yuanDeleteOwnedProgIdKey PROG_ID
    DeleteRegKey HKCR "${PROG_ID}\shell\Yuna"
    ReadRegStr $R9 HKCR "${PROG_ID}\DefaultIcon" ""
    ${if} $R9 == "$INSTDIR\yuna.exe"
        DeleteRegKey HKCR "${PROG_ID}\DefaultIcon"
    ${elseIf} $R9 == "$INSTDIR\resources\assets\icon.ico"
        DeleteRegKey HKCR "${PROG_ID}\DefaultIcon"
    ${endIf}
!macroend

; 删除 Yuna 原生消息主机在 Chrome、Edge、Firefox 的注册
!macro yuanDeleteNativeMessagingHostKeys
    DeleteRegKey HKCU "SOFTWARE\Google\Chrome\NativeMessagingHosts\com.yuna.download_host"
    DeleteRegKey HKCU "SOFTWARE\Microsoft\Edge\NativeMessagingHosts\com.yuna.download_host"
    DeleteRegKey HKCU "SOFTWARE\Mozilla\NativeMessagingHosts\com.yuna.download_host"
!macroend

; 在 64 位与 32 位注册表视图中清理原生消息主机注册
!macro yuanDeleteNativeMessagingHosts
    ${if} ${RunningX64}
        SetRegView 64
        !insertmacro yuanDeleteNativeMessagingHostKeys
        SetRegView 32
        !insertmacro yuanDeleteNativeMessagingHostKeys
        SetRegView 64
    ${else}
        SetRegView 32
        !insertmacro yuanDeleteNativeMessagingHostKeys
    ${endIf}
!macroend

; 仅当开机启动项数据指向当前安装目录时才删除对应注册表值
!macro yuanDeleteOwnedRunValue VALUE_NAME
    ReadRegStr $R9 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${VALUE_NAME}"
    ${if} $R9 != ""
        ${if} $R9 == "$INSTDIR\yuna.exe"
            DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${VALUE_NAME}"
        ${elseIf} $R9 == '"$INSTDIR\yuna.exe"'
            DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${VALUE_NAME}"
        ${elseIf} $R9 == "$INSTDIR\yuna.exe --openAsHidden"
            DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${VALUE_NAME}"
        ${elseIf} $R9 == '"$INSTDIR\yuna.exe" --openAsHidden'
            DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${VALUE_NAME}"
        ${endIf}
    ${endIf}
!macroend

!macro customHeader
    ShowInstDetails show
    ShowUninstDetails show
!macroend

!ifndef BUILD_UNINSTALLER
!include "nsDialogs.nsh"

Var YunaDataMode
Var YunaDataRoot
Var YunaDataDialog
Var YunaDataRadioSystem
Var YunaDataRadioYuna
Var YunaDataRadioCustom
Var YunaDataPathEdit
Var YunaDataBrowseBtn

; 数据目录选择页：系统默认 / 安装目录旁 yuna_database / 自定义数据根目录
!macro customPageAfterChangeDir
    Page custom YunaDataPageCreate YunaDataPageLeave
!macroend

Function YunaDataPageCreate
    nsDialogs::Create 1018
    Pop $YunaDataDialog
    ${If} $YunaDataDialog == error
        Abort
    ${EndIf}

    ${NSD_CreateLabel} 0 0 100% 10u "请选择 Yuna 应用数据（userData）与临时文件的存放位置："
    Pop $0
    ${NSD_CreateRadioButton} 0 14u 100% 12u "系统默认（%APPDATA%\Yuna，临时文件在系统 %TEMP%）"
    Pop $YunaDataRadioSystem
    ${NSD_CreateRadioButton} 0 28u 100% 12u "安装目录旁的 yuna_database（临时文件放在其 temp 子目录）"
    Pop $YunaDataRadioYuna
    ${NSD_CreateRadioButton} 0 42u 100% 12u "自定义数据根目录（应用数据放该目录，临时文件放其 temp 子目录）"
    Pop $YunaDataRadioCustom
    ${NSD_CreateText} 12u 56u 76% 12u ""
    Pop $YunaDataPathEdit
    ${NSD_CreateButton} 90% 56u 10% 12u "浏览..."
    Pop $YunaDataBrowseBtn

    ${NSD_OnClick} $YunaDataRadioSystem YunaDataRadioChanged
    ${NSD_OnClick} $YunaDataRadioYuna YunaDataRadioChanged
    ${NSD_OnClick} $YunaDataRadioCustom YunaDataRadioChanged
    ${NSD_OnClick} $YunaDataBrowseBtn YunaDataBrowseClicked

    ; 读取上次安装的选择（升级时预填）
    StrCpy $YunaDataMode "system"
    StrCpy $YunaDataRoot ""
    ${If} ${FileExists} "$INSTDIR\yuna-data.ini"
        ReadINIStr $0 "$INSTDIR\yuna-data.ini" "data" "mode"
        ${If} $0 == "system"
        ${OrIf} $0 == "yuna_database"
        ${OrIf} $0 == "custom"
            StrCpy $YunaDataMode $0
        ${EndIf}
        ReadINIStr $0 "$INSTDIR\yuna-data.ini" "data" "root"
        StrCpy $YunaDataRoot $0
    ${EndIf}
    ${NSD_SetText} $YunaDataPathEdit "$YunaDataRoot"

    ${If} $YunaDataMode == "custom"
        ${NSD_Check} $YunaDataRadioCustom
    ${ElseIf} $YunaDataMode == "yuna_database"
        ${NSD_Check} $YunaDataRadioYuna
    ${Else}
        ${NSD_Check} $YunaDataRadioSystem
    ${EndIf}

    Call YunaDataRadioChanged
    nsDialogs::Show
FunctionEnd

Function YunaDataRadioChanged
    ${NSD_GetState} $YunaDataRadioCustom $0
    ${If} $0 == ${BST_CHECKED}
        EnableWindow $YunaDataPathEdit 1
        EnableWindow $YunaDataBrowseBtn 1
    ${Else}
        EnableWindow $YunaDataPathEdit 0
        EnableWindow $YunaDataBrowseBtn 0
    ${EndIf}
FunctionEnd

Function YunaDataBrowseClicked
    ${NSD_GetText} $YunaDataPathEdit $0
    ${If} $0 == ""
        StrCpy $0 "$INSTDIR"
    ${EndIf}
    nsDialogs::SelectFolderDialog "选择数据根目录" "$0"
    Pop $0
    ${If} $0 != "error"
        ${NSD_SetText} $YunaDataPathEdit "$0"
    ${EndIf}
FunctionEnd

Function YunaDataPageLeave
    ${NSD_GetState} $YunaDataRadioCustom $0
    ${If} $0 == ${BST_CHECKED}
        ${NSD_GetText} $YunaDataPathEdit $YunaDataRoot
        ${If} $YunaDataRoot == ""
            MessageBox MB_OK|MB_ICONEXCLAMATION "请填写自定义数据根目录，或改选默认位置。" /SD IDOK
            Abort
        ${EndIf}
        ClearErrors
        CreateDirectory "$YunaDataRoot"
        IfErrors 0 YunaDataDirReady
            MessageBox MB_OK|MB_ICONEXCLAMATION "无法创建数据目录：$YunaDataRoot$\n$\n请选择其他位置，或改选默认位置。" /SD IDOK
            Abort
        YunaDataDirReady:
        ; perMachine 安装以管理员身份创建目录，需要保证普通用户也可写入
        nsExec::ExecToLog `"$SYSDIR\icacls.exe" "$YunaDataRoot" /grant "*S-1-5-32-545:(OI)(CI)M"`
        Pop $0
        StrCpy $YunaDataMode "custom"
    ${Else}
        ${NSD_GetState} $YunaDataRadioYuna $0
        ${If} $0 == ${BST_CHECKED}
            StrCpy $YunaDataMode "yuna_database"
        ${Else}
            StrCpy $YunaDataMode "system"
        ${EndIf}
    ${EndIf}
FunctionEnd
!endif

!ifndef BUILD_UNINSTALLER
Function YuanMoveLegacyInstallDir
    Exch $R6

    ${if} $R6 == ""
        Goto _yuan_legacy_move_done
    ${endIf}
    GetFullPathName $R7 "$R6\."
    GetFullPathName $R3 "$INSTDIR\."
    ${if} $R7 == $R3
        DetailPrint "Skipping legacy path because it matches the current install directory: $R6"
        Goto _yuan_legacy_move_done
    ${endIf}

    Push $R6
    Call YuanCheckProductInstallDir
    ${if} $R4 != 1
        DetailPrint "Skipping legacy path that is not a Yuan installation: $R6"
        Goto _yuan_legacy_move_done
    ${endIf}

    IfFileExists "$R6\*.*" 0 _yuan_legacy_move_done
        DetailPrint "Moving previous Yuan installation at $R6 out of the way..."
        SetOutPath $TEMP
        nsExec::ExecToStack `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "Get-CimInstance -ClassName Win32_Process | Where-Object { $$_.ExecutablePath -and $$_.ExecutablePath.StartsWith('$R6', [System.StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }"`
        Pop $0
        Pop $1
        Sleep 1000
        StrCpy $R8 0

    _yuan_legacy_find_free_stale:
        IfFileExists "$R6._stale_$R8" 0 _yuan_legacy_found_free_stale
        IntOp $R8 $R8 + 1
        Goto _yuan_legacy_find_free_stale

    _yuan_legacy_found_free_stale:
        ClearErrors
        Rename "$R6" "$R6._stale_$R8"
        IfErrors 0 _yuan_legacy_stale_moved
            DetailPrint "Waiting for file locks at $R6 to clear..."
            nsExec::ExecToStack `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "Get-CimInstance -ClassName Win32_Process | Where-Object { $$_.ExecutablePath -and $$_.ExecutablePath.StartsWith('$R6', [System.StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }"`
            Pop $0
            Pop $1
            Sleep 2000
            ClearErrors
            Rename "$R6" "$R6._stale_$R8"
            IfErrors 0 _yuan_legacy_stale_moved
            DetailPrint "Legacy installation at $R6 is still in use; leaving it unchanged."
            Goto _yuan_legacy_move_done
    _yuan_legacy_stale_moved:
        ExecShell "" "cmd.exe" `/c ping -n 61 127.0.0.1 >nul & rd /s /q "$R6._stale_$R8"` SW_HIDE

    _yuan_legacy_move_done:
        ClearErrors
        Pop $R6
FunctionEnd

!macro yuanMoveLegacyInstallDir ROOT_KEY
    ReadRegStr $R6 ${ROOT_KEY} "${INSTALL_REGISTRY_KEY}" InstallLocation
    Push $R6
    Call YuanMoveLegacyInstallDir
!macroend
!endif

; 结束用户所选 Super Agent 模块目录内的进程，避免其继承安装目录工作目录而阻塞整目录替换
!macro yuanKillUserModuleProcesses
    nsExec::ExecToStack `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$configPaths = @((Join-Path $$env:APPDATA 'Yuna\super-agent\config.json'), (Join-Path $$INSTDIR '..\yuna_database\super-agent\config.json')); foreach ($$configPath in $$configPaths) { $$cfg = Get-Content -LiteralPath $$configPath -Raw -ErrorAction SilentlyContinue | ConvertFrom-Json -ErrorAction SilentlyContinue; if ($$cfg -and $$cfg.activeModule -and $$cfg.activeModule.selection -and $$cfg.activeModule.selection.path) { $$modulePath = [System.IO.Path]::GetFullPath([string]$$cfg.activeModule.selection.path).TrimEnd('\') + '\'; Get-CimInstance -ClassName Win32_Process | Where-Object { $$_.ExecutablePath -and $$_.ExecutablePath.StartsWith($$modulePath, [System.StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue } } }"`
    Pop $0
    Pop $1
!macroend

!macro customCheckAppRunning
    SetDetailsPrint both
    DetailPrint "Preparing installation..."
    DetailPrint "Extracting Yuan runtime files. This can take a few minutes on slower disks or while antivirus scanning is active."

    ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0

    ${if} $R0 == 0
        ${if} ${isUpdated}
            DetailPrint `Waiting for "${PRODUCT_NAME}" to finish shutting down...`
            Sleep 8000
            ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
            ${if} $R0 != 0
                nsExec::ExecToStack 'taskkill /F /IM openclaw-gateway.exe'
                Pop $0
                Pop $1
                !insertmacro yuanKillUserModuleProcesses
                Goto done_killing
            ${endIf}
        ${endIf}
        ${if} ${isUpdated}
        ${else}
            MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK doStopProcess
            Quit
        ${endIf}

        doStopProcess:
        DetailPrint `Closing running "${PRODUCT_NAME}"...`

        nsExec::ExecToStack `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "Get-CimInstance -ClassName Win32_Process | Where-Object { $$_.ExecutablePath -and $$_.ExecutablePath.StartsWith('$INSTDIR', [System.StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }"`
        Pop $0
        Pop $1

        ${if} $0 != 0
            nsExec::ExecToStack 'taskkill /F /T /IM "${APP_EXECUTABLE_FILENAME}"'
            Pop $0
            Pop $1
        ${endIf}

        nsExec::ExecToStack 'taskkill /F /IM openclaw-gateway.exe'
        Pop $0
        Pop $1
        !insertmacro yuanKillUserModuleProcesses

        Sleep 5000
        DetailPrint "Processes terminated. Continuing installation..."

        done_killing:
            ${nsProcess::Unload}
    ${endIf}

    nsExec::ExecToStack `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "Get-CimInstance -ClassName Win32_Process | Where-Object { $$_.ExecutablePath -and $$_.ExecutablePath.StartsWith('$INSTDIR', [System.StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }"`
    Pop $0
    Pop $1

    nsExec::ExecToStack 'taskkill /F /T /IM "${APP_EXECUTABLE_FILENAME}"'
    Pop $0
    Pop $1
    nsExec::ExecToStack 'taskkill /F /IM openclaw-gateway.exe'
    Pop $0
    Pop $1
    !insertmacro yuanKillUserModuleProcesses

    Sleep 2000

    StrCpy $R7 0
    _yuan_verify_closed:
        nsExec::ExecToStack `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "if (Get-CimInstance -ClassName Win32_Process | Where-Object { $$_.Name -ieq '${APP_EXECUTABLE_FILENAME}' }) { exit 0 } else { exit 1 }"`
        Pop $R0
        Pop $R1
        ${if} $R0 != 0
            nsExec::ExecToStack 'cmd.exe /c tasklist /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" | find /I "${APP_EXECUTABLE_FILENAME}" >nul'
            Pop $R0
            Pop $R1
        ${endIf}
        ${if} $R0 == 0
            IntOp $R7 $R7 + 1
            DetailPrint `Waiting for "${PRODUCT_NAME}" to close (attempt $R7)...`
            nsExec::ExecToStack 'taskkill /F /T /IM "${APP_EXECUTABLE_FILENAME}"'
            Pop $0
            Pop $1
            nsExec::ExecToStack `cmd.exe /c wmic process where "name='${APP_EXECUTABLE_FILENAME}'" call terminate`
            Pop $0
            Pop $1
            Sleep 2000
            ${if} $R7 < 5
                Goto _yuan_verify_closed
            ${endIf}
            MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "${PRODUCT_NAME} is still running and cannot be replaced safely. Please close ${PRODUCT_NAME} and retry installation." /SD IDCANCEL IDRETRY _yuan_verify_closed
            SetErrorLevel 2
            Quit
        ${endIf}

    !ifndef BUILD_UNINSTALLER
        StrCpy $yuanRollbackDir ""
        ReadRegStr $yuanLegacyCurrentUserDir HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
        ReadRegStr $yuanLegacyMachineDir HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
        SetOutPath $TEMP

        Push $INSTDIR
        Call YuanIsDirectoryEmpty
        Pop $R4
        ${if} $R4 == 1
            Goto _instdir_clean
        ${endIf}
            Push $INSTDIR
            Call YuanCheckProductInstallDir
            ${if} $R4 != 1
                DetailPrint "Existing install directory is not a Yuan installation; aborting to avoid replacing unrelated files: $INSTDIR"
                MessageBox MB_OK|MB_ICONEXCLAMATION "The selected folder is not empty and is not a complete ${PRODUCT_NAME} installation. Please choose an empty folder or an existing ${PRODUCT_NAME} folder.$\n$\nIf the folder is left over from an interrupted installation, delete it (or choose a new empty folder), then run the installer again." /SD IDOK
                SetErrorLevel 2
                Quit
            ${endIf}
            DetailPrint "Moving previous installation out of the way..."
            StrCpy $R8 0
        _find_free_stale:
            IfFileExists "$INSTDIR._stale_$R8" 0 _found_free_stale
            IntOp $R8 $R8 + 1
            Goto _find_free_stale

        _found_free_stale:
            StrCpy $R7 0
        _yuan_retry_rename_install_dir:
            ClearErrors
            Rename "$INSTDIR" "$INSTDIR._stale_$R8"
            IfErrors 0 _stale_moved
            IntOp $R7 $R7 + 1
            ${if} $R7 > 2
                Goto _yuan_install_dir_locked
            ${endIf}
            DetailPrint "Previous installation directory is still in use; waiting for locks to clear and retrying (attempt $R7)..."
            nsExec::ExecToStack `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "Get-CimInstance -ClassName Win32_Process | Where-Object { $$_.ExecutablePath -and $$_.ExecutablePath.StartsWith('$INSTDIR', [System.StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }"`
            Pop $0
            Pop $1
            nsExec::ExecToStack 'taskkill /F /T /IM "${APP_EXECUTABLE_FILENAME}"'
            Pop $0
            Pop $1
            nsExec::ExecToStack 'taskkill /F /IM openclaw-gateway.exe'
            Pop $0
            Pop $1
            !insertmacro yuanKillUserModuleProcesses
            Sleep 2000
            Goto _yuan_retry_rename_install_dir

        _yuan_install_dir_locked:
            DetailPrint "Unable to move previous installation; existing files were left unchanged: $INSTDIR"
            MessageBox MB_OK|MB_ICONEXCLAMATION "Unable to replace the previous ${PRODUCT_NAME} installation because files in the installation folder are still in use.$\n$\nThe existing installation was left unchanged. Close any program that may be using files in $\"$INSTDIR$\" (including terminals, editors, debuggers or helper scripts), or restart Windows, then run the installer again." /SD IDOK
            SetErrorLevel 2
            Quit
        _stale_moved:
            StrCpy $yuanRollbackDir "$INSTDIR._stale_$R8"
            CreateDirectory "$INSTDIR"
        _instdir_clean:

        IfFileExists "$INSTDIR\resources\openclaw\skills\*.*" 0 _openclaw_skills_clean
            DetailPrint "Removing stale bundled OpenClaw skills from previous install..."
            nsExec::ExecToStack 'cmd.exe /c rd /s /q "$INSTDIR\resources\openclaw\skills"'
            Pop $0
            Pop $1
            RMDir /r "$INSTDIR\resources\openclaw\skills"
        _openclaw_skills_clean:
    !endif
!macroend

!macro customUnInstallCheck
    ${if} $R0 != 0
        DetailPrint "Old uninstaller exited with code $R0. Continuing with overwrite install..."
    ${endIf}
    ClearErrors
!macroend

!macro customUnInstallCheckCurrentUser
    ${if} $R0 != 0
        DetailPrint "Old uninstaller (current user) exited with code $R0. Continuing..."
    ${endIf}
    ClearErrors
!macroend

!macro customInstall
    DetailPrint "Core files extracted. Finalizing system integration..."
    ; 写入安装器数据目录选择（页面未运行/静默安装时变量为空：不写，保留旧选择）
    ${If} $YunaDataMode != ""
        WriteINIStr "$INSTDIR\yuna-data.ini" "data" "mode" "$YunaDataMode"
        WriteINIStr "$INSTDIR\yuna-data.ini" "data" "root" "$YunaDataRoot"
        DetailPrint "Data directory mode: $YunaDataMode"
    ${EndIf}
    ; 文件夹专属====子菜单子菜单项 - 通过项目管理创建
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\a项目管理创建" "" "通过项目管理创建"
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\a项目管理创建" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\a项目管理创建\command" "" '"$INSTDIR\yuna.exe" "create_project" "%1"'

    ; 文件夹专属====子菜单项 - 音视频和图片查看
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\b音视频和图片查看" "" "音视频和图片查看"
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\b音视频和图片查看" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\b音视频和图片查看\command" "" '"$INSTDIR\yuna.exe" "look_imageAndVideo" "%1"'

    ; 文件夹专属====子菜单项 - 软件终端打开
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\c软件终端打开" "" "软件命令终端打开"
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\c软件终端打开" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\c软件终端打开\command" "" '"$INSTDIR\yuna.exe" "open_terminal" "%1"'

    ; 文件夹专属====子菜单项 - 软件终端打开
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\d图片压缩" "" "压缩所有图片"
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\d图片压缩" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\d图片压缩\command" "" '"$INSTDIR\yuna.exe" "folder_compress_image" "%1"'

    ; 文件夹专属====子菜单项 - 软件终端打开
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\e图片转码webp" "" "图片批量转换为WebP"
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\e图片转码webp" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\e图片转码webp\command" "" '"$INSTDIR\yuna.exe" "folder_format_image_to_webp" "%1"'

    ; 文件夹专属====子菜单项 - 软件终端打开
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\f图片合成pdf" "" "所有图片合成为pdf"
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\f图片合成pdf" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\f图片合成pdf\command" "" '"$INSTDIR\yuna.exe" "folder_compound_image_to_pdf" "%1"'

    ; 文件夹专属====子菜单项 - 局域网共享
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\e局域网共享" "" "局域网共享"
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\e局域网共享" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\e局域网共享\command" "" '"$INSTDIR\yuna.exe" "share_folder_to_serve" "%1"'

    ; 音频专属====子菜单项 - 查看
    WriteRegStr HKCR "{ec5bedf8-b6ab-442a-9bfc-14d7526d5e8f}\shell\a查看" "" "查看"
    WriteRegStr HKCR "{ec5bedf8-b6ab-442a-9bfc-14d7526d5e8f}\shell\a查看" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "{ec5bedf8-b6ab-442a-9bfc-14d7526d5e8f}\shell\a查看" "Position" "Top"
    WriteRegStr HKCR "{ec5bedf8-b6ab-442a-9bfc-14d7526d5e8f}\shell\a查看\command" "" '"$INSTDIR\yuna.exe" "look_imageAndVideo" "%1"'

    ; 音频专属====子菜单项 - 格式转码
    WriteRegStr HKCR "{ec5bedf8-b6ab-442a-9bfc-14d7526d5e8f}\shell\b格式转码" "" "格式转码"
    WriteRegStr HKCR "{ec5bedf8-b6ab-442a-9bfc-14d7526d5e8f}\shell\b格式转码" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "{ec5bedf8-b6ab-442a-9bfc-14d7526d5e8f}\shell\b格式转码\command" "" '"$INSTDIR\yuna.exe" "format_video" "%1"'

    ; pdf专属====子菜单项 - 查看
    WriteRegStr HKCR "{ee2e0046-a866-48dd-bef6-2e402a80bb5b}\shell\a查看" "" "查看"
    WriteRegStr HKCR "{ee2e0046-a866-48dd-bef6-2e402a80bb5b}\shell\a查看" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "{ee2e0046-a866-48dd-bef6-2e402a80bb5b}\shell\a查看" "Position" "Top"
    WriteRegStr HKCR "{ee2e0046-a866-48dd-bef6-2e402a80bb5b}\shell\a查看\command" "" '"$INSTDIR\yuna.exe" "look_pdf_file" "%1"'

    ; pdf专属====子菜单项 - 文件压缩
    WriteRegStr HKCR "{ee2e0046-a866-48dd-bef6-2e402a80bb5b}\shell\bpdf压缩" "" "文件压缩"
    WriteRegStr HKCR "{ee2e0046-a866-48dd-bef6-2e402a80bb5b}\shell\bpdf压缩" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "{ee2e0046-a866-48dd-bef6-2e402a80bb5b}\shell\bpdf压缩\command" "" '"$INSTDIR\yuna.exe" "compress_pdf" "%1"'

    ; 图像专属====子菜单项 - 查看
    WriteRegStr HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\a查看图片" "" "查看图片"
    WriteRegStr HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\a查看图片" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\a查看图片" "Position" "Top"
    WriteRegStr HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\a查看图片\command" "" '"$INSTDIR\yuna.exe" "look_imageAndVideo" "%1"'

    ; 图像专属====子菜单项 - 压缩图片
    WriteRegStr HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\b压缩图片" "" "压缩图片"
    WriteRegStr HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\b压缩图片" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\b压缩图片\command" "" '"$INSTDIR\yuna.exe" "compress_image" "%1"'

    ; 图像专属====子菜单项 - 转码为png
    WriteRegStr HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\c转码为png" "" "转码为png"
    WriteRegStr HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\c转码为png" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\c转码为png\command" "" '"$INSTDIR\yuna.exe" "format_image_to_png" "%1"'

    ; 图像专属====子菜单项 - 转码为jpeg
    WriteRegStr HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\d转码为jpeg" "" "转码为jpeg"
    WriteRegStr HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\d转码为jpeg" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\d转码为jpeg\command" "" '"$INSTDIR\yuna.exe" "format_image_to_jpeg" "%1"'

    ; 图像专属====子菜单项 - 转码为webp;
    WriteRegStr HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\e转码为webp" "" "转码为webp"
    WriteRegStr HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\e转码为webp" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\e转码为webp\command" "" '"$INSTDIR\yuna.exe" "format_image_to_webp" "%1"'

    ; 图像专属====子菜单项 - 转码为gif;
    WriteRegStr HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\f转码为gif" "" "转码为gif"
    WriteRegStr HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\f转码为gif" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\f转码为gif\command" "" '"$INSTDIR\yuna.exe" "format_image_to_gif" "%1"'

    ; 文件夹
    WriteRegStr HKCR "Directory\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "Directory\shell\Yuna" "MUIVerb" "Yuna"
    WriteRegStr HKCR "Directory\shell\Yuna" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "Directory\shell\Yuna" "SubCommands" ""
    WriteRegStr HKCR "Directory\shell\Yuna" "ExtendedSubCommandsKey" "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}"

    ; 清理旧版命名"猿平台"的注册表残留
    DeleteRegKey HKCR "Directory\shell\猿平台"
    DeleteRegKey HKCR "*\shell\猿平台"

    ; 清理旧版命名"猿平台"的 SystemFileAssociations 注册残留
    DeleteRegKey HKCR "SystemFileAssociations\.pdf\shell\猿平台"
    DeleteRegKey HKCR "SystemFileAssociations\.flv\shell\猿平台"
    DeleteRegKey HKCR "SystemFileAssociations\.mp4\shell\猿平台"
    DeleteRegKey HKCR "SystemFileAssociations\.mkv\shell\猿平台"
    DeleteRegKey HKCR "SystemFileAssociations\.m3u8\shell\猿平台"
    DeleteRegKey HKCR "SystemFileAssociations\.avi\shell\猿平台"
    DeleteRegKey HKCR "SystemFileAssociations\.mp3\shell\猿平台"
    DeleteRegKey HKCR "SystemFileAssociations\.wmv\shell\猿平台"
    DeleteRegKey HKCR "SystemFileAssociations\.flac\shell\猿平台"
    DeleteRegKey HKCR "SystemFileAssociations\.jpg\shell\猿平台"
    DeleteRegKey HKCR "SystemFileAssociations\.jpeg\shell\猿平台"
    DeleteRegKey HKCR "SystemFileAssociations\.png\shell\猿平台"
    DeleteRegKey HKCR "SystemFileAssociations\.gif\shell\猿平台"
    DeleteRegKey HKCR "SystemFileAssociations\.webp\shell\猿平台"
    DeleteRegKey HKCR "SystemFileAssociations\.txt\shell\猿平台"
    DeleteRegKey HKCR "SystemFileAssociations\.md\shell\猿平台"

    ; 打开方式菜单
    WriteRegStr HKCR "Applications\yuna.exe\shell\open\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'
    WriteRegStr HKCR "Applications\yuna.exe\DefaultIcon" "" "$INSTDIR\resources\assets\icon.ico"

    ; 下载中心协议与种子文件关联指向当前安装目录
    WriteRegStr HKCR "yuna" "" "URL:yuna"
    WriteRegStr HKCR "yuna" "URL Protocol" ""
    WriteRegStr HKCR "yuna\shell\open\command" "" '"$INSTDIR\yuna.exe" "%1"'
    WriteRegStr HKCR "magnet" "" "URL:magnet"
    WriteRegStr HKCR "magnet" "URL Protocol" ""
    WriteRegStr HKCR "magnet\shell\open\command" "" '"$INSTDIR\yuna.exe" "%1"'
    WriteRegStr HKCR ".torrent\OpenWithProgids" "Yuna.torrent" ""

    ; 清理开发环境写入的当前用户 yuna 协议覆盖
    ReadRegStr $R9 HKCU "Software\Classes\yuna\shell\open\command" ""
    ${if} $R9 != '"$INSTDIR\yuna.exe" "%1"'
        WriteRegStr HKCU "Software\Classes\yuna" "" "URL:yuna"
        WriteRegStr HKCU "Software\Classes\yuna" "URL Protocol" ""
        WriteRegStr HKCU "Software\Classes\yuna\shell\open\command" "" '"$INSTDIR\yuna.exe" "%1"'
    ${endif}

    ; 添加对特定文件类型的支持
    ; ncm为默认操作方式注册
    WriteRegStr HKCR ".ncm" "" "ncm_file"
    WriteRegStr HKCR "ncm_file\shell\Yuna" "" "解密到当前文件夹"
    WriteRegStr HKCR "ncm_file\shell\Yuna\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'
    WriteRegStr HKCR "ncm_file\DefaultIcon" "" "$INSTDIR\resources\assets\icon.ico"

    ; 文件类型 .pdf
    WriteRegStr HKCR "SystemFileAssociations\.pdf\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "SystemFileAssociations\.pdf\shell\Yuna" "MUIVerb" "Yuna"
    WriteRegStr HKCR "SystemFileAssociations\.pdf\shell\Yuna" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "SystemFileAssociations\.pdf\shell\Yuna" "SubCommands" ""
    WriteRegStr HKCR "SystemFileAssociations\.pdf\shell\Yuna" "ExtendedSubCommandsKey" "{ee2e0046-a866-48dd-bef6-2e402a80bb5b}"

    ; 文件类型 .flv
    ; flv格式
    WriteRegStr HKCR "SystemFileAssociations\.flv\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "SystemFileAssociations\.flv\shell\Yuna" "MUIVerb" "Yuna"
    WriteRegStr HKCR "SystemFileAssociations\.flv\shell\Yuna" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "SystemFileAssociations\.flv\shell\Yuna" "SubCommands" ""
    WriteRegStr HKCR "SystemFileAssociations\.flv\shell\Yuna" "ExtendedSubCommandsKey" "{ec5bedf8-b6ab-442a-9bfc-14d7526d5e8f}"

    ; 文件类型 .mp4
    ; mp4格式
    WriteRegStr HKCR "SystemFileAssociations\.mp4\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "SystemFileAssociations\.mp4\shell\Yuna" "MUIVerb" "Yuna"
    WriteRegStr HKCR "SystemFileAssociations\.mp4\shell\Yuna" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "SystemFileAssociations\.mp4\shell\Yuna" "SubCommands" ""
    WriteRegStr HKCR "SystemFileAssociations\.mp4\shell\Yuna" "ExtendedSubCommandsKey" "{ec5bedf8-b6ab-442a-9bfc-14d7526d5e8f}"

    ; mkv格式
    WriteRegStr HKCR "SystemFileAssociations\.mkv\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "SystemFileAssociations\.mkv\shell\Yuna" "MUIVerb" "Yuna"
    WriteRegStr HKCR "SystemFileAssociations\.mkv\shell\Yuna" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "SystemFileAssociations\.mkv\shell\Yuna" "SubCommands" ""
    WriteRegStr HKCR "SystemFileAssociations\.mkv\shell\Yuna" "ExtendedSubCommandsKey" "{ec5bedf8-b6ab-442a-9bfc-14d7526d5e8f}"

    ; m3u8格式
    WriteRegStr HKCR "SystemFileAssociations\.m3u8\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "SystemFileAssociations\.m3u8\shell\Yuna" "MUIVerb" "Yuna"
    WriteRegStr HKCR "SystemFileAssociations\.m3u8\shell\Yuna" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "SystemFileAssociations\.m3u8\shell\Yuna" "SubCommands" ""
    WriteRegStr HKCR "SystemFileAssociations\.m3u8\shell\Yuna" "ExtendedSubCommandsKey" "{ec5bedf8-b6ab-442a-9bfc-14d7526d5e8f}"

    ; avi格式
    WriteRegStr HKCR "SystemFileAssociations\.avi\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "SystemFileAssociations\.avi\shell\Yuna" "MUIVerb" "Yuna"
    WriteRegStr HKCR "SystemFileAssociations\.avi\shell\Yuna" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "SystemFileAssociations\.avi\shell\Yuna" "SubCommands" ""
    WriteRegStr HKCR "SystemFileAssociations\.avi\shell\Yuna" "ExtendedSubCommandsKey" "{ec5bedf8-b6ab-442a-9bfc-14d7526d5e8f}"

    ; mp3格式
    WriteRegStr HKCR "SystemFileAssociations\.mp3\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "SystemFileAssociations\.mp3\shell\Yuna" "MUIVerb" "Yuna"
    WriteRegStr HKCR "SystemFileAssociations\.mp3\shell\Yuna" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "SystemFileAssociations\.mp3\shell\Yuna" "SubCommands" ""
    WriteRegStr HKCR "SystemFileAssociations\.mp3\shell\Yuna" "ExtendedSubCommandsKey" "{ec5bedf8-b6ab-442a-9bfc-14d7526d5e8f}"

    ; wmv格式
    WriteRegStr HKCR "SystemFileAssociations\.wmv\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "SystemFileAssociations\.wmv\shell\Yuna" "MUIVerb" "Yuna"
    WriteRegStr HKCR "SystemFileAssociations\.wmv\shell\Yuna" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "SystemFileAssociations\.wmv\shell\Yuna" "SubCommands" ""
    WriteRegStr HKCR "SystemFileAssociations\.wmv\shell\Yuna" "ExtendedSubCommandsKey" "{ec5bedf8-b6ab-442a-9bfc-14d7526d5e8f}"

    ; flac格式
    WriteRegStr HKCR "SystemFileAssociations\.flac\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "SystemFileAssociations\.flac\shell\Yuna" "MUIVerb" "Yuna"
    WriteRegStr HKCR "SystemFileAssociations\.flac\shell\Yuna" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "SystemFileAssociations\.flac\shell\Yuna" "SubCommands" ""
    WriteRegStr HKCR "SystemFileAssociations\.flac\shell\Yuna" "ExtendedSubCommandsKey" "{ec5bedf8-b6ab-442a-9bfc-14d7526d5e8f}"

    ; jpg格式
    WriteRegStr HKCR "SystemFileAssociations\.jpg\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "SystemFileAssociations\.jpg\shell\Yuna" "MUIVerb" "Yuna"
    WriteRegStr HKCR "SystemFileAssociations\.jpg\shell\Yuna" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "SystemFileAssociations\.jpg\shell\Yuna" "SubCommands" ""
    WriteRegStr HKCR "SystemFileAssociations\.jpg\shell\Yuna" "ExtendedSubCommandsKey" "{f66783b9-afc3-4117-8594-7ccb2bd3667c}"

    ; jpeg格式
    WriteRegStr HKCR "SystemFileAssociations\.jpeg\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "SystemFileAssociations\.jpeg\shell\Yuna" "MUIVerb" "Yuna"
    WriteRegStr HKCR "SystemFileAssociations\.jpeg\shell\Yuna" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "SystemFileAssociations\.jpeg\shell\Yuna" "SubCommands" ""
    WriteRegStr HKCR "SystemFileAssociations\.jpeg\shell\Yuna" "ExtendedSubCommandsKey" "{f66783b9-afc3-4117-8594-7ccb2bd3667c}"

    ; png格式
    WriteRegStr HKCR "SystemFileAssociations\.png\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "SystemFileAssociations\.png\shell\Yuna" "MUIVerb" "Yuna"
    WriteRegStr HKCR "SystemFileAssociations\.png\shell\Yuna" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "SystemFileAssociations\.png\shell\Yuna" "SubCommands" ""
    WriteRegStr HKCR "SystemFileAssociations\.png\shell\Yuna" "ExtendedSubCommandsKey" "{f66783b9-afc3-4117-8594-7ccb2bd3667c}"

    ; gif格式
    WriteRegStr HKCR "SystemFileAssociations\.gif\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "SystemFileAssociations\.gif\shell\Yuna" "MUIVerb" "Yuna"
    WriteRegStr HKCR "SystemFileAssociations\.gif\shell\Yuna" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "SystemFileAssociations\.gif\shell\Yuna" "SubCommands" ""
    WriteRegStr HKCR "SystemFileAssociations\.gif\shell\Yuna" "ExtendedSubCommandsKey" "{f66783b9-afc3-4117-8594-7ccb2bd3667c}"

    ; webp格式
    WriteRegStr HKCR "SystemFileAssociations\.webp\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "SystemFileAssociations\.webp\shell\Yuna" "MUIVerb" "Yuna"
    WriteRegStr HKCR "SystemFileAssociations\.webp\shell\Yuna" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "SystemFileAssociations\.webp\shell\Yuna" "SubCommands" ""
    WriteRegStr HKCR "SystemFileAssociations\.webp\shell\Yuna" "ExtendedSubCommandsKey" "{f66783b9-afc3-4117-8594-7ccb2bd3667c}"

    ; 文件类型 .txt（通过记事本打开）
    WriteRegStr HKCR "SystemFileAssociations\.txt\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "SystemFileAssociations\.txt\shell\Yuna" "MUIVerb" "Yuna"
    WriteRegStr HKCR "SystemFileAssociations\.txt\shell\Yuna" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "SystemFileAssociations\.txt\shell\Yuna\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'

    ; 文件类型 .md（通过记事本打开）
    WriteRegStr HKCR "SystemFileAssociations\.md\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "SystemFileAssociations\.md\shell\Yuna" "MUIVerb" "Yuna"
    WriteRegStr HKCR "SystemFileAssociations\.md\shell\Yuna" "Icon" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "SystemFileAssociations\.md\shell\Yuna\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'


    ;WriteRegStr HKCR ".svg" "" "svg_file"
    ;WriteRegStr HKCR "svg_file\shell\Yuna" "" "通过 Yuna 打开"
    ;WriteRegStr HKCR "svg_file\shell\Yuna\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'
    ;WriteRegStr HKCR "svg_file\DefaultIcon" "" "$INSTDIR\yuna.exe"

    ; 获取安装目录
    SetOutPath "$INSTDIR"

    ; 在 HKCU 中添加注册表项
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\MyComputer\NameSpace\{3003502f-78af-46fc-b73f-481ab7ae1179}" "" "Yuna"
    WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\MyComputer\NameSpace\{3003502f-78af-46fc-b73f-481ab7ae1179}" "HiddenByDefault" 1

    ; 设置 GUID 显示图标和路径
    WriteRegStr HKCR "CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}" "" "Yuna"
    WriteRegStr HKCR "CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}\DefaultIcon" "" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}" "LocalizedString" "Yuna"          ; 设置描述
    WriteRegStr HKCR "CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}" "TileInfo" "prop:System.ItemAuthors"          ; 设置描述
    WriteRegStr HKCR "CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}" "System.ItemAuthors" "双击运行Yuna"          ; 设置描述
    WriteRegStr HKCR "CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}" "InfoTip" "双击运行Yuna"          ; 设置描述

    ; WriteRegStr HKCU "Software\Classes\CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}" "" "Yuna"
    ; WriteRegStr HKCU "Software\Classes\CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}\DefaultIcon" "" "$INSTDIR\resources\assets\icon.ico"
    ; WriteRegStr HKCU "Software\Classes\CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}" "LocalizedString" "Yuna"          ; 设置描述
    ; WriteRegStr HKCU "Software\Classes\CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}" "TileInfo" "prop:System.ItemAuthors"          ; 设置描述
    ; WriteRegStr HKCU "Software\Classes\CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}" "System.ItemAuthors" "双击运行Yuna"          ; 设置描述
    ; WriteRegStr HKCU "Software\Classes\CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}" "InfoTip" "双击运行Yuna"          ; 设置描述
    ; WriteRegStr HKCU "Software\Classes\CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}\InProcServer32" "" "$SYSDIR\shell32.dll"
    ; WriteRegStr HKCU "Software\Classes\CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}\Shell\Open\Command" "" '"$INSTDIR\yuna.exe"'
    ; WriteRegStr HKCU "Software\Classes\CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}\Shell\Delete" "" "请在应用中移除"

    DetailPrint "Moving stale Yuan installations from previous install scopes..."
    Push $yuanLegacyCurrentUserDir
    Call YuanMoveLegacyInstallDir
    Push $yuanLegacyMachineDir
    Call YuanMoveLegacyInstallDir

    ${if} $yuanRollbackDir != ""
        ExecShell "" "cmd.exe" `/c ping -n 61 127.0.0.1 >nul & rd /s /q "$yuanRollbackDir"` SW_HIDE
    ${endIf}

    DetailPrint "Clearing stale Yuan registry entries from the opposite install scope..."
    ${if} $installMode == "all"
        DeleteRegKey HKCU "${UNINSTALL_REGISTRY_KEY}"
        DeleteRegKey HKCU "${INSTALL_REGISTRY_KEY}"
        !ifdef UNINSTALL_REGISTRY_KEY_2
            DeleteRegKey HKCU "${UNINSTALL_REGISTRY_KEY_2}"
        !endif
    ${else}
        DeleteRegKey HKLM "${UNINSTALL_REGISTRY_KEY}"
        DeleteRegKey HKLM "${INSTALL_REGISTRY_KEY}"
        !ifdef UNINSTALL_REGISTRY_KEY_2
            DeleteRegKey HKLM "${UNINSTALL_REGISTRY_KEY_2}"
        !endif
    ${endIf}
    ClearErrors

    ; 刷新资源管理器缓存，应用右键和关联变化
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x0000, i 0, i 0)'
!macroend

!macro customUnInstall
    ; 删除本安装器独占的 Yuna GUID 上下文菜单键
    DeleteRegKey HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\a项目管理创建"
    DeleteRegKey HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\b音视频和图片查看"
    DeleteRegKey HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\c软件终端打开"
    DeleteRegKey HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\d图片压缩"
    DeleteRegKey HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\e图片转码webp"
    DeleteRegKey HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell\f图片合成pdf"
    DeleteRegKey HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}\shell"
    DeleteRegKey HKCR "{cffb7935-2e1c-4a4b-98fe-59e9fead6be4}"

    ; 删除 pdf 类独占的 GUID 上下文菜单键
    DeleteRegKey HKCR "{ee2e0046-a866-48dd-bef6-2e402a80bb5b}\shell\a查看"
    DeleteRegKey HKCR "{ee2e0046-a866-48dd-bef6-2e402a80bb5b}\shell\bpdf压缩"
    DeleteRegKey HKCR "{ee2e0046-a866-48dd-bef6-2e402a80bb5b}\shell"
    DeleteRegKey HKCR "{ee2e0046-a866-48dd-bef6-2e402a80bb5b}"

    ; 删除音频类独占的 GUID 上下文菜单键
    DeleteRegKey HKCR "{ec5bedf8-b6ab-442a-9bfc-14d7526d5e8f}\shell\a查看"
    DeleteRegKey HKCR "{ec5bedf8-b6ab-442a-9bfc-14d7526d5e8f}\shell\b格式转码"
    DeleteRegKey HKCR "{ec5bedf8-b6ab-442a-9bfc-14d7526d5e8f}\shell"
    DeleteRegKey HKCR "{ec5bedf8-b6ab-442a-9bfc-14d7526d5e8f}"

    ; 删除图像类独占的 GUID 上下文菜单键
    DeleteRegKey HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\a查看"
    DeleteRegKey HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\b压缩图片"
    DeleteRegKey HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\c转码为png"
    DeleteRegKey HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\d转码为jpeg"
    DeleteRegKey HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\e转码为webp"
    DeleteRegKey HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell\f转码为gif"
    DeleteRegKey HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}\shell"
    DeleteRegKey HKCR "{f66783b9-afc3-4117-8594-7ccb2bd3667c}"

    ; 删除文件夹与打开方式入口（Yuna 独占）
    DeleteRegKey HKCR "Directory\shell\Yuna"
    DeleteRegKey HKCR "Applications\yuna.exe"

    ; 删除下载中心协议与种子文件关联，仅在命令仍指向当前安装目录时删除
    ReadRegStr $R9 HKCR "yuna\shell\open\command" ""
    ${if} $R9 == '"$INSTDIR\yuna.exe" "%1"'
        DeleteRegKey HKCR "yuna"
    ${endif}
    ReadRegStr $R9 HKCR "magnet\shell\open\command" ""
    ${if} $R9 == '"$INSTDIR\yuna.exe" "%1"'
        DeleteRegKey HKCR "magnet"
    ${endif}
    DeleteRegValue HKCR ".torrent\OpenWithProgids" "Yuna.torrent"
    ReadRegStr $R9 HKCU "Software\Classes\yuna\shell\open\command" ""
    ${if} $R9 == '"$INSTDIR\yuna.exe" "%1"'
        DeleteRegKey HKCU "Software\Classes\yuna"
    ${endif}

    ; SystemFileAssociations 仅删除 Yuna 子键，保留其他程序的菜单
    DeleteRegKey HKCR "SystemFileAssociations\.pdf\shell\Yuna"
    DeleteRegKey HKCR "SystemFileAssociations\.flv\shell\Yuna"
    DeleteRegKey HKCR "SystemFileAssociations\.mp4\shell\Yuna"
    DeleteRegKey HKCR "SystemFileAssociations\.mkv\shell\Yuna"
    DeleteRegKey HKCR "SystemFileAssociations\.m3u8\shell\Yuna"
    DeleteRegKey HKCR "SystemFileAssociations\.avi\shell\Yuna"
    DeleteRegKey HKCR "SystemFileAssociations\.mp3\shell\Yuna"
    DeleteRegKey HKCR "SystemFileAssociations\.wmv\shell\Yuna"
    DeleteRegKey HKCR "SystemFileAssociations\.flac\shell\Yuna"
    DeleteRegKey HKCR "SystemFileAssociations\.jpg\shell\Yuna"
    DeleteRegKey HKCR "SystemFileAssociations\.jpeg\shell\Yuna"
    DeleteRegKey HKCR "SystemFileAssociations\.png\shell\Yuna"
    DeleteRegKey HKCR "SystemFileAssociations\.gif\shell\Yuna"
    DeleteRegKey HKCR "SystemFileAssociations\.webp\shell\Yuna"
    DeleteRegKey HKCR "SystemFileAssociations\.txt\shell\Yuna"
    DeleteRegKey HKCR "SystemFileAssociations\.md\shell\Yuna"

    ; ncm 仅清理 Yuna 专属菜单与图标，不动共享的扩展名键
    !insertmacro yuanDeleteOwnedProgIdKey ncm_file
    ReadRegStr $R9 HKCR ".ncm" ""
    ${if} $R9 == "ncm_file"
        DeleteRegValue HKCR ".ncm" ""
    ${endIf}

    ; 一次性迁移清理：更新安装复用旧卸载器时跳过，避免破坏运行期注册
    ${ifNot} ${isUpdated}
        ; 清理旧版直接 ProgID 方式注册的 Yuna 菜单与图标
        !insertmacro yuanDeleteOwnedProgIdKey flv_file
        !insertmacro yuanDeleteOwnedProgIdKey mp4_file
        !insertmacro yuanDeleteOwnedProgIdKey mkv_file
        !insertmacro yuanDeleteOwnedProgIdKey ogv_file
        !insertmacro yuanDeleteOwnedProgIdKey m3u8_file
        !insertmacro yuanDeleteOwnedProgIdKey avi_file
        !insertmacro yuanDeleteOwnedProgIdKey mp3_file
        !insertmacro yuanDeleteOwnedProgIdKey wmv_file
        !insertmacro yuanDeleteOwnedProgIdKey flav_file
        !insertmacro yuanDeleteOwnedProgIdKey jpg_file
        !insertmacro yuanDeleteOwnedProgIdKey png_file
        !insertmacro yuanDeleteOwnedProgIdKey gif_file
        !insertmacro yuanDeleteOwnedProgIdKey bmp_file
        !insertmacro yuanDeleteOwnedProgIdKey svg_file
        !insertmacro yuanDeleteOwnedProgIdKey webp_file

        ; 清理旧版 *\shell 直接注册和 Yuna_Extended 入口
        DeleteRegKey HKCR "Yuna_Extended"
        DeleteRegKey HKCR "*\shell\Yuna"

        ; 清理旧版命名"猿平台"的残留
        DeleteRegKey HKCR "Directory\shell\猿平台"
        DeleteRegKey HKCR "*\shell\猿平台"
        DeleteRegKey HKCR "SystemFileAssociations\.pdf\shell\猿平台"
        DeleteRegKey HKCR "SystemFileAssociations\.flv\shell\猿平台"
        DeleteRegKey HKCR "SystemFileAssociations\.mp4\shell\猿平台"
        DeleteRegKey HKCR "SystemFileAssociations\.mkv\shell\猿平台"
        DeleteRegKey HKCR "SystemFileAssociations\.m3u8\shell\猿平台"
        DeleteRegKey HKCR "SystemFileAssociations\.avi\shell\猿平台"
        DeleteRegKey HKCR "SystemFileAssociations\.mp3\shell\猿平台"
        DeleteRegKey HKCR "SystemFileAssociations\.wmv\shell\猿平台"
        DeleteRegKey HKCR "SystemFileAssociations\.flac\shell\猿平台"
        DeleteRegKey HKCR "SystemFileAssociations\.jpg\shell\猿平台"
        DeleteRegKey HKCR "SystemFileAssociations\.jpeg\shell\猿平台"
        DeleteRegKey HKCR "SystemFileAssociations\.png\shell\猿平台"
        DeleteRegKey HKCR "SystemFileAssociations\.gif\shell\猿平台"
        DeleteRegKey HKCR "SystemFileAssociations\.webp\shell\猿平台"
        DeleteRegKey HKCR "SystemFileAssociations\.txt\shell\猿平台"
        DeleteRegKey HKCR "SystemFileAssociations\.md\shell\猿平台"

        ; 清理原生消息主机注册，覆盖 32 位与 64 位视图
        !insertmacro yuanDeleteNativeMessagingHosts

        ; 清理开机启动项，仅删除指向当前安装目录的值
        !insertmacro yuanDeleteOwnedRunValue "Yuna"
        !insertmacro yuanDeleteOwnedRunValue "yuna"
    ${endIf}

    ; 删除安装目录：先用系统原生 rd 快速删除 openclaw 及插件的大量小文件，再用 RMDir /r 兜底清理残留
    Push $INSTDIR
    Call un.YuanCheckProductInstallDir
    ${if} $R4 == 1
        DetailPrint "Removing installation directory..."
        nsExec::ExecToStack 'cmd.exe /c rd /s /q "$INSTDIR"'
        Pop $0
        Pop $1
        RMDir /r "$INSTDIR"
    ${else}
        DetailPrint "Skipping uninstall directory removal because it is not a Yuan installation: $INSTDIR"
    ${endIf}

    ; 删除 HKCU 中的注册表项
    DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\MyComputer\NameSpace\{3003502f-78af-46fc-b73f-481ab7ae1179}"
    DeleteRegKey HKCR "CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}"
    ; DeleteRegKey HKCU "Software\Classes\CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}"

    ; 刷新资源管理器缓存，应用右键和关联变化
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x0000, i 0, i 0)'
!macroend
