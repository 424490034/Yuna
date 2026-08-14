!macro customInstall
    ; 通用文件类型
    WriteRegStr HKCR "*\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "*\shell\Yuna" "MUIVerb" "Yuna"
    WriteRegStr HKCR "*\shell\Yuna" "Icon" "$INSTDIR\yuna.exe"
    WriteRegStr HKCR "*\shell\Yuna" "SubCommands" ""

    ; 使用 ExtendedSubCommandsKey
    WriteRegStr HKCR "*\shell\Yuna" "ExtendedSubCommandsKey" "Yuna_Extended"

    ; 子菜单项 - 通过智能识别打开
    WriteRegStr HKCR "Yuna_Extended\shell\智能识别" "" "智能识别打开"
    WriteRegStr HKCR "Yuna_Extended\shell\智能识别" "Icon" "$INSTDIR\yuna.exe"
    WriteRegStr HKCR "Yuna_Extended\shell\智能识别\command" "" '"$INSTDIR\yuna.exe" "open_auto" "%1"'

    ; 子菜单项 - 通过项目管理创建
    WriteRegStr HKCR "Yuna_Extended\shell\项目管理创建" "" "通过项目管理创建"
    WriteRegStr HKCR "Yuna_Extended\shell\项目管理创建" "Icon" "$INSTDIR\yuna.exe"
    WriteRegStr HKCR "Yuna_Extended\shell\项目管理创建\command" "" '"$INSTDIR\yuna.exe" "create_project" "%1"'

    ; 子菜单项 - 通过视频打开
    WriteRegStr HKCR "Yuna_Extended\shell\视频打开" "" "通过视频打开"
    WriteRegStr HKCR "Yuna_Extended\shell\视频打开" "Icon" "$INSTDIR\yuna.exe"
    WriteRegStr HKCR "Yuna_Extended\shell\视频打开\command" "" '"$INSTDIR\yuna.exe" "open_video" "%1"'

    ; 子菜单项 - 通过音频打开
    WriteRegStr HKCR "Yuna_Extended\shell\音频打开" "" "通过音频打开"
    WriteRegStr HKCR "Yuna_Extended\shell\音频打开" "Icon" "$INSTDIR\yuna.exe"
    WriteRegStr HKCR "Yuna_Extended\shell\音频打开\command" "" '"$INSTDIR\yuna.exe" "open_audio" "%1"'

    ; 子菜单项 - 通过软件终端打开
    WriteRegStr HKCR "Yuna_Extended\shell\软件终端打开" "" "通过软件终端打开"
    WriteRegStr HKCR "Yuna_Extended\shell\软件终端打开" "Icon" "$INSTDIR\yuna.exe"
    WriteRegStr HKCR "Yuna_Extended\shell\软件终端打开\command" "" '"$INSTDIR\yuna.exe" "open_terminal" "%1"'

    ; 文件夹
    WriteRegStr HKCR "Directory\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "Directory\shell\Yuna" "MUIVerb" "Yuna"
    WriteRegStr HKCR "Directory\shell\Yuna" "Icon" "$INSTDIR\yuna.exe"
    WriteRegStr HKCR "Directory\shell\Yuna" "SubCommands" ""
    WriteRegStr HKCR "Directory\shell\Yuna" "ExtendedSubCommandsKey" "Yuna_Extended"

    ; 打开方式菜单
    WriteRegStr HKCR "Applications\yuna.exe\shell\open\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'
    WriteRegStr HKCR "Applications\yuna.exe\DefaultIcon" "" "$INSTDIR\yuna.exe"

    ; 添加对特定文件类型的支持
    WriteRegStr HKCR ".ncm" "" "ncm_file"
    WriteRegStr HKCR "ncm_file\shell\Yuna" "" "通过 Yuna 解密到当前文件夹"
    WriteRegStr HKCR "ncm_file\shell\Yuna\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'
    WriteRegStr HKCR "ncm_file\DefaultIcon" "" "$INSTDIR\yuna.exe"

    WriteRegStr HKCR ".flv" "" "flv_file"
    WriteRegStr HKCR "flv_file\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "flv_file\shell\Yuna\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'
    WriteRegStr HKCR "flv_file\DefaultIcon" "" "$INSTDIR\yuna.exe"

    WriteRegStr HKCR ".mp4" "" "mp4_file"
    WriteRegStr HKCR "mp4_file\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "mp4_file\shell\Yuna\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'
    WriteRegStr HKCR "mp4_file\DefaultIcon" "" "$INSTDIR\yuna.exe"

    WriteRegStr HKCR ".mkv" "" "mkv_file"
    WriteRegStr HKCR "mkv_file\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "mkv_file\shell\Yuna\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'
    WriteRegStr HKCR "mkv_file\DefaultIcon" "" "$INSTDIR\yuna.exe"

    WriteRegStr HKCR ".ogv" "" "ogv_file"
    WriteRegStr HKCR "ogv_file\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "ogv_file\shell\Yuna\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'
    WriteRegStr HKCR "ogv_file\DefaultIcon" "" "$INSTDIR\yuna.exe"

    WriteRegStr HKCR ".m3u8" "" "m3u8_file"
    WriteRegStr HKCR "m3u8_file\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "m3u8_file\shell\Yuna\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'
    WriteRegStr HKCR "m3u8_file\DefaultIcon" "" "$INSTDIR\yuna.exe"

    WriteRegStr HKCR ".avi" "" "avi_file"
    WriteRegStr HKCR "avi_file\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "avi_file\shell\Yuna\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'
    WriteRegStr HKCR "avi_file\DefaultIcon" "" "$INSTDIR\yuna.exe"

    WriteRegStr HKCR ".mp3" "" "mp3_file"
    WriteRegStr HKCR "mp3_file\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "mp3_file\shell\Yuna\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'
    WriteRegStr HKCR "mp3_file\DefaultIcon" "" "$INSTDIR\yuna.exe"

    WriteRegStr HKCR ".wmv" "" "wmv_file"
    WriteRegStr HKCR "wmv_file\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "wmv_file\shell\Yuna\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'
    WriteRegStr HKCR "wmv_file\DefaultIcon" "" "$INSTDIR\yuna.exe"

    WriteRegStr HKCR ".flav" "" "flav_file"
    WriteRegStr HKCR "flav_file\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "flav_file\shell\Yuna\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'
    WriteRegStr HKCR "flav_file\DefaultIcon" "" "$INSTDIR\yuna.exe"

    WriteRegStr HKCR ".jpg" "" "jpg_file"
    WriteRegStr HKCR "jpg_file\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "jpg_file\shell\Yuna\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'
    WriteRegStr HKCR "jpg_file\DefaultIcon" "" "$INSTDIR\yuna.exe"

    WriteRegStr HKCR ".png" "" "png_file"
    WriteRegStr HKCR "png_file\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "png_file\shell\Yuna\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'
    WriteRegStr HKCR "png_file\DefaultIcon" "" "$INSTDIR\yuna.exe"

    WriteRegStr HKCR ".gif" "" "gif_file"
    WriteRegStr HKCR "gif_file\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "gif_file\shell\Yuna\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'
    WriteRegStr HKCR "gif_file\DefaultIcon" "" "$INSTDIR\yuna.exe"

    WriteRegStr HKCR ".bmp" "" "bmp_file"
    WriteRegStr HKCR "bmp_file\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "bmp_file\shell\Yuna\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'
    WriteRegStr HKCR "bmp_file\DefaultIcon" "" "$INSTDIR\yuna.exe"

    WriteRegStr HKCR ".svg" "" "svg_file"
    WriteRegStr HKCR "svg_file\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "svg_file\shell\Yuna\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'
    WriteRegStr HKCR "svg_file\DefaultIcon" "" "$INSTDIR\yuna.exe"

    WriteRegStr HKCR ".webp" "" "webp_file"
    WriteRegStr HKCR "webp_file\shell\Yuna" "" "通过 Yuna 打开"
    WriteRegStr HKCR "webp_file\shell\Yuna\command" "" '"$INSTDIR\yuna.exe" "read" "%1"'
    WriteRegStr HKCR "webp_file\DefaultIcon" "" "$INSTDIR\yuna.exe"

    ; 获取安装目录
    SetOutPath "$INSTDIR"

    ; 在 HKCU 中添加注册表项
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\MyComputer\NameSpace\{3003502f-78af-46fc-b73f-481ab7ae1179}" "" "Yuna"
    WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\MyComputer\NameSpace\{3003502f-78af-46fc-b73f-481ab7ae1179}" "HiddenByDefault" "1"

    ; 设置 GUID 显示图标和路径
    WriteRegStr HKCR "CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}" "" "Yuna"
    WriteRegStr HKCR "CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}\DefaultIcon" "" "$INSTDIR\resources\assets\icon.ico"
    WriteRegStr HKCR "CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}" "LocalizedString" "Yuna"          ; 设置描述
    WriteRegStr HKCR "CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}" "TileInfo" "prop:System.ItemAuthors"          ; 设置描述
    WriteRegStr HKCR "CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}" "System.ItemAuthors" "双击运行 Yuna"          ; 设置描述
    WriteRegStr HKCR "CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}" "InfoTip" "双击运行 Yuna"          ; 设置描述
    WriteRegStr HKCR "CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}\InProcServer32" "" "$SYSDIR\shell32.dll"
    WriteRegStr HKCR "CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}\Shell\Open\Command" "" '"$INSTDIR\yuna.exe"'
    WriteRegStr HKCR "CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}\Shell\Delete" "" "请在应用中移除"

    ; WriteRegStr HKCU "Software\Classes\CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}" "" "Yuna"
    ; WriteRegStr HKCU "Software\Classes\CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}\DefaultIcon" "" "$INSTDIR\resources\assets\icon.ico"
    ; WriteRegStr HKCU "Software\Classes\CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}" "LocalizedString" "Yuna"          ; 设置描述
    ; WriteRegStr HKCU "Software\Classes\CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}" "TileInfo" "prop:System.ItemAuthors"          ; 设置描述
    ; WriteRegStr HKCU "Software\Classes\CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}" "System.ItemAuthors" "双击运行 Yuna"          ; 设置描述
    ; WriteRegStr HKCU "Software\Classes\CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}" "InfoTip" "双击运行 Yuna"          ; 设置描述
    ; WriteRegStr HKCU "Software\Classes\CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}\InProcServer32" "" "$SYSDIR\shell32.dll"
    ; WriteRegStr HKCU "Software\Classes\CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}\Shell\Open\Command" "" '"$INSTDIR\yuna.exe"'
    ; WriteRegStr HKCU "Software\Classes\CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}\Shell\Delete" "" "请在应用中移除"
!macroend

!macro customUninstall
    ; 删除通用文件类型支持
    DeleteRegKey HKCR "*\shell\Yuna\shell\智能识别"
    DeleteRegKey HKCR "*\shell\Yuna\shell\项目管理创建"
    DeleteRegKey HKCR "*\shell\Yuna\shell\视频打开"
    DeleteRegKey HKCR "*\shell\Yuna\shell\音频打开"
    DeleteRegKey HKCR "*\shell\Yuna\shell\软件终端打开"
    DeleteRegKey HKCR "*\shell\Yuna"

    ; 删除文件夹支持
    DeleteRegKey HKCR "Directory\shell\Yuna\shell\智能识别"
    DeleteRegKey HKCR "Directory\shell\Yuna\shell\项目管理创建"
    DeleteRegKey HKCR "Directory\shell\Yuna\shell\视频打开"
    DeleteRegKey HKCR "Directory\shell\Yuna\shell\音频打开"
    DeleteRegKey HKCR "Directory\shell\Yuna\shell\软件终端打开"
    DeleteRegKey HKCR "Directory\shell\Yuna"

    ; 删除特定文件类型支持
    DeleteRegKey HKCR ".flv"
    DeleteRegKey HKCR "flv_file\shell\Yuna"
    DeleteRegKey HKCR "flv_file"

    DeleteRegKey HKCR ".mp4"
    DeleteRegKey HKCR "mp4_file\shell\Yuna"
    DeleteRegKey HKCR "mp4_file"

    DeleteRegKey HKCR ".mkv"
    DeleteRegKey HKCR "mkv_file\shell\Yuna"
    DeleteRegKey HKCR "mkv_file"

    DeleteRegKey HKCR ".ncm"
    DeleteRegKey HKCR "ncm_file\shell\Yuna"
    DeleteRegKey HKCR "ncm_file"

    DeleteRegKey HKCR ".ogv"
    DeleteRegKey HKCR "ogv_file\shell\Yuna"
    DeleteRegKey HKCR "ogv_file"

    DeleteRegKey HKCR ".m3u8"
    DeleteRegKey HKCR "m3u8_file\shell\Yuna"
    DeleteRegKey HKCR "m3u8_file"

    DeleteRegKey HKCR ".avi"
    DeleteRegKey HKCR "avi_file\shell\Yuna"
    DeleteRegKey HKCR "avi_file"

    DeleteRegKey HKCR ".mp3"
    DeleteRegKey HKCR "mp3_file\shell\Yuna"
    DeleteRegKey HKCR "mp3_file"

    DeleteRegKey HKCR ".wmv"
    DeleteRegKey HKCR "wmv_file\shell\Yuna"
    DeleteRegKey HKCR "wmv_file"

    DeleteRegKey HKCR ".flav"
    DeleteRegKey HKCR "flav_file\shell\Yuna"
    DeleteRegKey HKCR "flav_file"

    DeleteRegKey HKCR ".jpg"
    DeleteRegKey HKCR "jpg_file\shell\Yuna"
    DeleteRegKey HKCR "jpg_file"

    DeleteRegKey HKCR ".png"
    DeleteRegKey HKCR "png_file\shell\Yuna"
    DeleteRegKey HKCR "png_file"

    DeleteRegKey HKCR ".gif"
    DeleteRegKey HKCR "gif_file\shell\Yuna"
    DeleteRegKey HKCR "gif_file"

    DeleteRegKey HKCR ".bmp"
    DeleteRegKey HKCR "bmp_file\shell\Yuna"
    DeleteRegKey HKCR "bmp_file"

    DeleteRegKey HKCR ".svg"
    DeleteRegKey HKCR "svg_file\shell\Yuna"
    DeleteRegKey HKCR "svg_file"

    DeleteRegKey HKCR ".webp"
    DeleteRegKey HKCR "webp_file\shell\Yuna"
    DeleteRegKey HKCR "webp_file"

    ; 删除安装目录
    RMDir /r "$INSTDIR"

    ; 删除 HKCU 中的注册表项
    DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\MyComputer\NameSpace\{3003502f-78af-46fc-b73f-481ab7ae1179}"
    DeleteRegKey HKCR "CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}"
    ; DeleteRegKey HKCU "Software\Classes\CLSID\{3003502f-78af-46fc-b73f-481ab7ae1179}"
    ; DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Yuna"
!macroend
