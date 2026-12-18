Var GameShortcutTarget
Var GameDesktopShortcut

; Preserve Tauri's AppUserModelID, arguments and any custom shortcut settings.
Function SetGameShortcutIcon
  Exch $R0
  System::Store "s"
  ${If} ${FileExists} "$R0"
    !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLink} r0 ""
    ${If} $0 P<> 0
      ${IUnknown::QueryInterface} $0 '("${IID_IPersistFile}",.r1)'
      ${If} $1 P<> 0
        ${IPersistFile::Load} $1 '(r10, ${STGM_READWRITE})i.r2'
        ${If} $2 = 0
          ${IShellLink::GetPath} $0 '(.r2, ${MAX_PATH}, 0, ${SLGP_RAWPATH})'
          ${If} $2 == $GameShortcutTarget
            ${IShellLink::SetIconLocation} $0 '(w "$INSTDIR\darkenlight-dl.ico", 0)'
            ${IPersistFile::Save} $1 '(r10, 1)'
            System::Call 'shell32::SHChangeNotify(i 0x2000, i 0x5, w r10, p 0)'
          ${EndIf}
        ${EndIf}
        ${IUnknown::Release} $1 ""
      ${EndIf}
      ${IUnknown::Release} $0 ""
    ${EndIf}
  ${EndIf}
  System::Store "l"
  Pop $R0
FunctionEnd

!macro NSIS_HOOK_POSTINSTALL
  StrCpy $GameShortcutTarget "$INSTDIR\${MAINBINARYNAME}.exe"
  StrCpy $GameDesktopShortcut "$DESKTOP\${PRODUCTNAME}.lnk"
  Push "$SMPROGRAMS\${PRODUCTNAME}.lnk"
  Call SetGameShortcutIcon
  ${If} ${Silent}
    Push $GameDesktopShortcut
    Call SetGameShortcutIcon
  ${EndIf}
!macroend

; In the interactive installer Tauri creates the desktop shortcut on the Finish page.
Function .onGUIEnd
  ${If} $GameDesktopShortcut != ""
    Push $GameDesktopShortcut
    Call SetGameShortcutIcon
  ${EndIf}
FunctionEnd
