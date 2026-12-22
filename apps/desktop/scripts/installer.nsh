; Included by electron-builder in the Windows installer (package.json, nsis.include).
;
; Uninstalling the app leaves the capture plugin and BepInEx in the game folder,
; still writing: say so before anything is removed. Not removed from here, other
; mods may use BepInEx. An update runs the old uninstaller too: silent then.
!macro customUnInit
  ${ifNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "Uninstalling Gear Solver does not remove its capture plugin from the game.$\r$\n$\r$\nTo remove it, first open Gear Solver, then Settings > Setup > Remove plugin (game closed).$\r$\n$\r$\nUninstall Gear Solver now anyway?" /SD IDYES IDYES +2
    Quit
  ${endIf}
!macroend
