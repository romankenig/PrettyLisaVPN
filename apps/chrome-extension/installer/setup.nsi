Unicode true
RequestExecutionLevel user
SetCompressor /SOLID lzma
Name "PrettyLisaVPN Chrome ${VERSION} (${CHANNEL})"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\PrettyLisaVPN\ChromeExtension\${CHANNEL}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "PrettyLisaVPN"
VIAddVersionKey "FileDescription" "PrettyLisaVPN Chrome installer"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "PrettyLisaVPN"

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"
!define MUI_ICON "${__FILEDIR__}\icon.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "$(Welcome)"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TEXT "$(Finished)"
!define MUI_FINISHPAGE_TEXT_LARGE
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "$(OpenChrome)"
!define MUI_FINISHPAGE_RUN_FUNCTION OpenChrome
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Russian"

LangString Welcome ${LANG_ENGLISH} "This installer prepares the Chrome extension and all connection components.$\r$\n$\r$\nClose Chrome before upgrading. Your account and extension settings are preserved.$\r$\n$\r$\nAt the end, add the prepared extension in Chrome. No separate scripts or component installers are required."
LangString Welcome ${LANG_RUSSIAN} "Мастер установит расширение Chrome и компоненты всех способов подключения.$\r$\n$\r$\nПеред обновлением закройте Chrome. Аккаунт и настройки расширения сохраняются.$\r$\n$\r$\nВ конце останется добавить подготовленное расширение в Chrome. Отдельные скрипты и установщики компонентов запускать не нужно."
LangString Finished ${LANG_ENGLISH} "Files and connection components are installed.$\r$\n$\r$\nIn Chrome:$\r$\n1. Enable Developer mode.$\r$\n2. Choose Load unpacked.$\r$\n3. Paste the copied folder path.$\r$\n$\r$\nFor an update, reload the existing extension.$\r$\n$\r$\nFolder: $INSTDIR"
LangString Finished ${LANG_RUSSIAN} "Файлы и компоненты подключения установлены.$\r$\n$\r$\nВ Chrome:$\r$\n1. Включите режим разработчика.$\r$\n2. Нажмите «Загрузить распакованное расширение».$\r$\n3. Вставьте скопированный путь к папке.$\r$\n$\r$\nПри обновлении перезагрузите уже добавленное расширение.$\r$\n$\r$\nПапка: $INSTDIR"
LangString OpenChrome ${LANG_ENGLISH} "Open Chrome and copy the extension folder path"
LangString OpenChrome ${LANG_RUSSIAN} "Открыть Chrome и скопировать путь к папке расширения"
LangString Failed ${LANG_ENGLISH} "Installation did not complete. Close Chrome and retry.$\r$\n$\r$\n$1"
LangString Failed ${LANG_RUSSIAN} "Установка не завершена. Закройте Chrome и повторите установку.$\r$\n$\r$\n$1"

Section
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\payload"
  File /r /x managed-source.tar.gz /x PrettyLisaVPN-Chrome-Setup.exe /x installer-identity.json "${PAYLOAD}\*"
  ${DisableX64FSRedirection}
  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\payload\setup.ps1" -NoOpen'
  ${EnableX64FSRedirection}
  Pop $0
  Pop $1
  ${If} $0 != 0
    IfSilent +2
    MessageBox MB_OK|MB_ICONSTOP "$(Failed)"
    SetErrorLevel 1
    Quit
  ${EndIf}
  SetErrorLevel 0
SectionEnd

Function OpenChrome
  ${DisableX64FSRedirection}
  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -STA -ExecutionPolicy Bypass -File "$PLUGINSDIR\payload\finish.ps1" -Destination "$INSTDIR"'
  ${EnableX64FSRedirection}
  Pop $0
  Pop $1
  ${If} $0 != 0
    ExecShell "open" "$INSTDIR"
  ${EndIf}
FunctionEnd
