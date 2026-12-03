!macro NSIS_HOOK_POSTINSTALL
  ; Map NSIS $LANGUAGE LCID to the editor's locale code.
  StrCpy $0 "en"
  ${If} $LANGUAGE == 1049
    StrCpy $0 "ru"
  ${ElseIf} $LANGUAGE == 1034
  ${OrIf} $LANGUAGE == 3082
    StrCpy $0 "es"
  ${ElseIf} $LANGUAGE == 1046
    StrCpy $0 "pt-BR"
  ${EndIf}

  ; Store fallback next to the executable for per-machine / elevated installs.
  ClearErrors
  FileOpen $1 "$INSTDIR\default-locale.txt" w
  ${IfNot} ${Errors}
    FileWrite $1 "$0"
    FileClose $1
  ${EndIf}

  ; Seed %APPDATA%\com.wormbench.sol\config.json on fresh installs without overwriting user changes.
  ${IfNot} ${FileExists} "$APPDATA\com.wormbench.sol\config.json"
    CreateDirectory "$APPDATA\com.wormbench.sol"
    ClearErrors
    FileOpen $1 "$APPDATA\com.wormbench.sol\config.json" w
    ${IfNot} ${Errors}
      FileWrite $1 '{"locale":"$0"}'
      FileClose $1
    ${EndIf}
  ${EndIf}
!macroend
