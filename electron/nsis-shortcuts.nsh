; 安装后重建快捷方式，统一带上 --no-sandbox。
; 背景：本机 Electron 不带该参数启动即崩（0xC0000003），
; 而 electron-builder 默认生成的桌面/开始菜单快捷方式不带参数。
; 此宏在默认安装逻辑之后执行，覆盖同名 .lnk。
!macro customInstall
  CreateShortcut "$DESKTOP\ChiefImageArchitect.lnk" "$INSTDIR\ChiefImageArchitect.exe" "--no-sandbox" "$INSTDIR\ChiefImageArchitect.exe" 0
  CreateShortcut "$SMPROGRAMS\ChiefImageArchitect.lnk" "$INSTDIR\ChiefImageArchitect.exe" "--no-sandbox" "$INSTDIR\ChiefImageArchitect.exe" 0
!macroend
