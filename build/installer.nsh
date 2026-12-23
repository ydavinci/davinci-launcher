; Up to 1.1.1 this app was called Davinci Launcher. "guid" in package.json is
; the id those versions were installed with. Keeping it makes Windows see this
; as an update, so the old app is replaced instead of staying next to this one.
;
; An update normally goes into the previous folder. Forget that folder when it
; is the old default, so the app moves to one with its new name. The old
; version is still removed: its uninstaller is found through its own entry.
!macro preInit
  ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${if} $0 == "$LOCALAPPDATA\Programs\davinci-launcher-claude"
    DeleteRegValue HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${endif}
!macroend
