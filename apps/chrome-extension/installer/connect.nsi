Unicode true
RequestExecutionLevel user
SetCompressor /SOLID lzma
Name "PrettyLisaVPN Connect ${VERSION}"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\PrettyLisaVPN\Connect\${BUILD}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "PrettyLisaVPN"
VIAddVersionKey "FileDescription" "PrettyLisaVPN Connect"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "PrettyLisaVPN"
!include "MUI2.nsh"
!include "LogicLib.nsh"
!define MUI_ICON "${__FILEDIR__}\icon.ico"
!define MUI_WELCOMEPAGE_TEXT "$(Welcome)"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TEXT "$(Finished)"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Russian"
LangString Welcome ${LANG_ENGLISH} "Install PrettyLisaVPN Connect to enable all connection methods in Chrome.$\r$\n$\r$\nKeep Chrome open. After installation, return to the extension to continue automatically."
LangString Welcome ${LANG_RUSSIAN} "Установите PrettyLisaVPN Connect, чтобы пользоваться всеми способами подключения в Chrome.$\r$\n$\r$\nОставьте Chrome открытым. После установки вернитесь в расширение — оно продолжит автоматически."
LangString Finished ${LANG_ENGLISH} "PrettyLisaVPN Connect is ready.$\r$\n$\r$\nReturn to the extension. No Chrome restart or separate sign-in is needed."
LangString Finished ${LANG_RUSSIAN} "PrettyLisaVPN Connect установлен.$\r$\n$\r$\nВернитесь в расширение. Перезапуск Chrome и отдельный вход не нужны."
Function .onInit
  ; A fresh directory also permits repair/reinstall while an identical old host
  ; is running. Register only after extraction; never overwrite a live executable.
  CreateDirectory "$LOCALAPPDATA\PrettyLisaVPN\Connect"
  GetTempFileName $INSTDIR "$LOCALAPPDATA\PrettyLisaVPN\Connect"
  Delete "$INSTDIR"
  CreateDirectory "$INSTDIR"
FunctionEnd
Section
  SetOutPath "$INSTDIR"
  File "${PAYLOAD}\PrettyLisaVPN-ChromeBridge.exe"
  File "${PAYLOAD}\native-host.json"
  File "${PAYLOAD}\app-native-host.json"
  File "${PAYLOAD}\build-identity.json"
  File "${PAYLOAD}\README.txt"
  ClearErrors
  WriteRegStr HKCU "Software\Google\Chrome\NativeMessagingHosts\com.prettylisavpn.chrome" "" "$INSTDIR\native-host.json"
  WriteRegStr HKCU "Software\Google\Chrome\NativeMessagingHosts\com.prettylisavpn.connect" "" "$INSTDIR\app-native-host.json"
  IfErrors failed
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\PrettyLisaVPNConnect" "DisplayName" "PrettyLisaVPN Connect"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\PrettyLisaVPNConnect" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\PrettyLisaVPNConnect" "UninstallString" '$\"$INSTDIR\Uninstall.exe$\"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\PrettyLisaVPNConnect" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\PrettyLisaVPNConnect" "NoRepair" 1
  SetErrorLevel 0
  Goto done
failed:
  MessageBox MB_ICONSTOP "PrettyLisaVPN Connect could not register with Chrome. Please retry installation." /SD IDOK
  SetErrorLevel 1
  Abort
done:
SectionEnd
Section "Uninstall"
  ReadRegStr $0 HKCU "Software\Google\Chrome\NativeMessagingHosts\com.prettylisavpn.chrome" ""
  ${If} $0 == "$INSTDIR\native-host.json"
    DeleteRegKey HKCU "Software\Google\Chrome\NativeMessagingHosts\com.prettylisavpn.chrome"
    DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\PrettyLisaVPNConnect"
  ${EndIf}
  ReadRegStr $0 HKCU "Software\Google\Chrome\NativeMessagingHosts\com.prettylisavpn.connect" ""
  ${If} $0 == "$INSTDIR\app-native-host.json"
    DeleteRegKey HKCU "Software\Google\Chrome\NativeMessagingHosts\com.prettylisavpn.connect"
  ${EndIf}
  ; Keep the durable device identity and never recursively delete app data.
  Delete "$INSTDIR\PrettyLisaVPN-ChromeBridge.exe"
  Delete "$INSTDIR\native-host.json"
  Delete "$INSTDIR\app-native-host.json"
  Delete "$INSTDIR\build-identity.json"
  Delete "$INSTDIR\README.txt"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
