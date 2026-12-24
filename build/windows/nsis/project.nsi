Unicode true

####
## Please note: Template replacements don't work in this file. They are provided with default defines like
## mentioned underneath.
## If the keyword is not defined, "wails_tools.nsh" will populate them.
## If they are defined here, "wails_tools.nsh" will not touch them. This allows you to use this project.nsi manually
## from outside of Wails for debugging and development of the installer.
##
## For development first make a wails nsis build to populate the "wails_tools.nsh":
## > wails build --target windows/amd64 --nsis
## Then you can call makensis on this file with specifying the path to your binary:
## For a AMD64 only installer:
## > makensis -DARG_WAILS_AMD64_BINARY=..\..\bin\app.exe
## For a ARM64 only installer:
## > makensis -DARG_WAILS_ARM64_BINARY=..\..\bin\app.exe
## For a installer with both architectures:
## > makensis -DARG_WAILS_AMD64_BINARY=..\..\bin\app-amd64.exe -DARG_WAILS_ARM64_BINARY=..\..\bin\app-arm64.exe
####
## The following information is taken from the wails_tools.nsh file, but they can be overwritten here.
####
## !define INFO_PROJECTNAME    "my-project" # Default "rogue-monkey"
## !define INFO_COMPANYNAME    "My Company" # Default "RogueMonkey"
## !define INFO_PRODUCTNAME    "My Product Name" # Default "RogueMonkey"
## !define INFO_PRODUCTVERSION "1.0.0"     # Default "0.1.0"
## !define INFO_COPYRIGHT      "(c) Now, My Company" # Default "(c) 2026, My Company"
###
## !define PRODUCT_EXECUTABLE  "Application.exe"      # Default "${INFO_PROJECTNAME}.exe"
## !define UNINST_KEY_NAME     "UninstKeyInRegistry"  # Default "${INFO_COMPANYNAME}${INFO_PRODUCTNAME}"
####
## !define REQUEST_EXECUTION_LEVEL "admin"            # Default "admin"  see also https://nsis.sourceforge.io/Docs/Chapter4.html
## !define WAILS_INSTALL_SCOPE     "user"             # Default "machine" - set to "user" for per-user install ($LOCALAPPDATA) without UAC prompt
####
## Include the wails tools
####
!include "wails_tools.nsh"
!include "LogicLib.nsh"
!include "WordFunc.nsh"

!if "${WAILS_INSTALL_SCOPE}" == "user"
    !define UNINST_ROOT_KEY HKCU
    !define DEFAULT_INSTDIR "$LOCALAPPDATA\Programs\${INFO_PRODUCTNAME}"
!else
    !define UNINST_ROOT_KEY HKLM
    !define DEFAULT_INSTDIR "$PROGRAMFILES64\${INFO_COMPANYNAME}\${INFO_PRODUCTNAME}"
!endif

# Legacy RequestMonkey identity (used to seamlessly replace older RequestMonkey installations).
!ifndef LEGACY_PRODUCTNAME
    !define LEGACY_PRODUCTNAME "RequestMonkey"
!endif
!ifndef LEGACY_EXECUTABLE
    !define LEGACY_EXECUTABLE "request-monkey.exe"
!endif
!ifndef LEGACY_UNINST_KEY_NAME
    !define LEGACY_UNINST_KEY_NAME "RequestMonkeyRequestMonkey"
!endif
!define LEGACY_UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${LEGACY_UNINST_KEY_NAME}"

# The version information for this two must consist of 4 parts
VIProductVersion "${INFO_PRODUCTVERSION}.0"
VIFileVersion    "${INFO_PRODUCTVERSION}.0"

VIAddVersionKey "CompanyName"     "${INFO_COMPANYNAME}"
VIAddVersionKey "FileDescription" "${INFO_PRODUCTNAME} Installer"
VIAddVersionKey "ProductVersion"  "${INFO_PRODUCTVERSION}"
VIAddVersionKey "FileVersion"     "${INFO_PRODUCTVERSION}"
VIAddVersionKey "LegalCopyright"  "${INFO_COPYRIGHT}"
VIAddVersionKey "ProductName"     "${INFO_PRODUCTNAME}"

# Enable HiDPI support. https://nsis.sourceforge.io/Reference/ManifestDPIAware
ManifestDPIAware true

!include "MUI2.nsh"

Var InstalledVersion
Var ExistingInstDir
Var IsExistingInstall
Var LegacyDetected
Var LegacyVersion
Var LegacyInstDir
Var InstallMode
Var WelcomeTitle
Var WelcomeText

!define MUI_ICON "..\icon.ico"
!define MUI_UNICON "..\icon.ico"
# !define MUI_WELCOMEFINISHPAGE_BITMAP "resources\leftimage.bmp" #Include this to add a bitmap on the left side of the Welcome Page. Must be a size of 164x314
!define MUI_FINISHPAGE_NOAUTOCLOSE # Wait on the INSTFILES page so the user can take a look into the details of the installation steps
!define MUI_ABORTWARNING # This will warn the user if they exit from the installer.

!define MUI_WELCOMEPAGE_TITLE "$WelcomeTitle"
!define MUI_WELCOMEPAGE_TEXT "$WelcomeText"

!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Launch ${INFO_PRODUCTNAME}"
!define MUI_FINISHPAGE_RUN_FUNCTION LaunchApplication

!insertmacro MUI_PAGE_WELCOME # Welcome to the installer page.
# !insertmacro MUI_PAGE_LICENSE "resources\eula.txt" # Adds a EULA page to the installer
!insertmacro MUI_PAGE_DIRECTORY # In which folder install page.
!insertmacro MUI_PAGE_INSTFILES # Installing page.
!insertmacro MUI_PAGE_FINISH # Finished installation page.

!insertmacro MUI_UNPAGE_INSTFILES # Uninstalling page

!insertmacro MUI_LANGUAGE "English" # Set the Language of the installer

## The following two statements can be used to sign the installer and the uninstaller. The path to the binaries are provided in %1
#!uninstfinalize 'signtool --file "%1"'
#!finalize 'signtool --file "%1"'

Name "${INFO_PRODUCTNAME}"
OutFile "..\..\..\bin\${INFO_PROJECTNAME}-${ARCH}-installer.exe" # Name of the installer's file.
InstallDir "${DEFAULT_INSTDIR}"
ShowInstDetails show # This will always show the installation details.

# Trims trailing backslashes from a path (preserving drive roots like "C:\").
Function TrimTrailingBackslash
    Exch $R0
    Push $R1
    Push $R2

    trim_loop:
        StrLen $R2 $R0
        ${If} $R2 <= 3
            Goto trim_done
        ${EndIf}
        StrCpy $R1 $R0 "" -1
        ${If} $R1 == "\"
            StrCpy $R0 $R0 -1
            Goto trim_loop
        ${EndIf}

    trim_done:
    Pop $R2
    Pop $R1
    Exch $R0
FunctionEnd

# Extracts the install directory from an UninstallString such as:
#   "C:\Users\Alice\AppData\Local\Programs\RogueMonkey\uninstall.exe"
#   "C:\Custom\RogueMonkey\uninstall.exe" /S
#   C:\Custom\RogueMonkey\uninstall.exe
Function ExtractInstDirFromUninstallString
    Exch $R0
    Push $R1
    Push $R2

    StrCpy $R1 $R0 1
    ${If} $R1 == '$\"'
        # Strip leading quote and take everything up to the matching closing quote.
        StrCpy $R0 $R0 "" 1
        StrCpy $R2 0
        find_quote_loop:
            StrCpy $R1 $R0 1 $R2
            ${If} $R1 == ""
            ${OrIf} $R1 == '$\"'
                Goto quote_found
            ${EndIf}
            IntOp $R2 $R2 + 1
            Goto find_quote_loop
        quote_found:
        StrCpy $R0 $R0 $R2
    ${EndIf}

    ${GetParent} "$R0" $R0

    Pop $R2
    Pop $R1
    Exch $R0
FunctionEnd

# Shared running-process detection and shutdown logic for installer and uninstaller.
!macro DEFINE_PROCESS_CHECK UN
    # Pushes "1" if ${PRODUCT_EXECUTABLE} (or legacy ${LEGACY_EXECUTABLE} during migration)
    # is currently running or locked, otherwise "0".
    Function ${UN}IsAppRunning
        Push $R0
        Push $R1
        Push $R2
        Push $R3
        Push $R4
        Push $R9

        StrCpy $R9 "0"

        # Enumerate running processes via Win32 Toolhelp32 (TH32CS_SNAPPROCESS = 0x00000002).
        # On 32-bit NSIS, sizeof(PROCESSENTRY32W) = 9*4 + 260*2 = 556 bytes.
        System::Call 'kernel32::CreateToolhelp32Snapshot(i 0x00000002, i 0) p.R0'
        ${If} $R0 != 0
        ${AndIf} $R0 != -1
            System::Call '*(i 556, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, &w260 "") p.R1'
            ${If} $R1 != 0
                System::Call 'kernel32::Process32FirstW(p R0, p R1) i.R2'
                ${DoWhile} $R2 != 0
                    System::Call '*$R1(i, i, i, i, i, i, i, i, i, &w260 .R3)'
                    ${If} $R3 == "${PRODUCT_EXECUTABLE}"
                        StrCpy $R9 "1"
                        ${ExitDo}
                    ${EndIf}
                    !if "${UN}" == ""
                        ${If} $LegacyDetected == "1"
                        ${AndIf} $R3 == "${LEGACY_EXECUTABLE}"
                            StrCpy $R9 "1"
                            ${ExitDo}
                        ${EndIf}
                    !endif
                    System::Call 'kernel32::Process32NextW(p R0, p R1) i.R2'
                ${Loop}
                System::Free $R1
            ${EndIf}
            System::Call 'kernel32::CloseHandle(p R0)'
        ${EndIf}

        # Secondary check: verify the installed executable is not currently write-locked.
        ${If} $R9 == "0"
        ${AndIf} ${FileExists} "$INSTDIR\${PRODUCT_EXECUTABLE}"
            ClearErrors
            FileOpen $R4 "$INSTDIR\${PRODUCT_EXECUTABLE}" a
            ${If} ${Errors}
                StrCpy $R9 "1"
            ${Else}
                FileClose $R4
            ${EndIf}
        ${EndIf}

        !if "${UN}" == ""
            ${If} $R9 == "0"
            ${AndIf} $LegacyDetected == "1"
            ${AndIf} $LegacyInstDir != ""
            ${AndIf} ${FileExists} "$LegacyInstDir\${LEGACY_EXECUTABLE}"
                ClearErrors
                FileOpen $R4 "$LegacyInstDir\${LEGACY_EXECUTABLE}" a
                ${If} ${Errors}
                    StrCpy $R9 "1"
                ${Else}
                    FileClose $R4
                ${EndIf}
            ${EndIf}
        !endif

        StrCpy $R0 $R9
        Pop $R9
        Pop $R4
        Pop $R3
        Pop $R2
        Pop $R1
        Exch $R0
    FunctionEnd

    Function ${UN}EnsureAppNotRunning
        Push $0
        Push $1

        check_running_loop:
            Call ${UN}IsAppRunning
            Pop $0
            ${If} $0 == "0"
                Goto app_not_running
            ${EndIf}

            ${If} ${Silent}
                DetailPrint "${INFO_PRODUCTNAME} is running. Attempting graceful shutdown..."
                nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /IM "${PRODUCT_EXECUTABLE}" /T'
                Pop $0
                Pop $1
                !if "${UN}" == ""
                    ${If} $LegacyDetected == "1"
                        nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /IM "${LEGACY_EXECUTABLE}" /T'
                        Pop $0
                        Pop $1
                    ${EndIf}
                !endif
                Sleep 1500

                Call ${UN}IsAppRunning
                Pop $0
                ${If} $0 == "0"
                    Goto app_not_running
                ${EndIf}

                DetailPrint "Forcing running process to close..."
                nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /IM "${PRODUCT_EXECUTABLE}" /T'
                Pop $0
                Pop $1
                !if "${UN}" == ""
                    ${If} $LegacyDetected == "1"
                        nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /IM "${LEGACY_EXECUTABLE}" /T'
                        Pop $0
                        Pop $1
                    ${EndIf}
                !endif
                Sleep 1000

                Call ${UN}IsAppRunning
                Pop $0
                ${If} $0 == "0"
                    Goto app_not_running
                ${EndIf}

                DetailPrint "Unable to close running application process."
                Pop $1
                Pop $0
                SetErrorLevel 1618
                Abort
            ${Else}
                MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION \
                    "${INFO_PRODUCTNAME} (or ${LEGACY_PRODUCTNAME}) is currently running.$\r$\n$\r$\nPlease close it and click Retry to continue, or Cancel to abort." \
                    IDRETRY check_running_loop
                Pop $1
                Pop $0
                SetErrorLevel 1602
                Abort "Operation cancelled because the application is running."
            ${EndIf}

        app_not_running:
        Pop $1
        Pop $0
    FunctionEnd
!macroend

!insertmacro DEFINE_PROCESS_CHECK ""
!insertmacro DEFINE_PROCESS_CHECK "un."

Function LaunchApplication
    !if "${WAILS_INSTALL_SCOPE}" == "user"
        Exec '"$INSTDIR\${PRODUCT_EXECUTABLE}"'
    !else
        # De-elevate when running from a per-machine (admin) installer.
        Exec '"$WINDIR\explorer.exe" "$INSTDIR\${PRODUCT_EXECUTABLE}"'
    !endif
FunctionEnd

Function .onInit
    !insertmacro wails.checkArchitecture

    StrCpy $InstalledVersion ""
    StrCpy $ExistingInstDir ""
    StrCpy $IsExistingInstall "0"
    StrCpy $LegacyDetected "0"
    StrCpy $LegacyVersion ""
    StrCpy $LegacyInstDir ""
    StrCpy $InstallMode "fresh"

    SetRegView 64
    ReadRegStr $InstalledVersion ${UNINST_ROOT_KEY} "${UNINST_KEY}" "DisplayVersion"
    ReadRegStr $ExistingInstDir ${UNINST_ROOT_KEY} "${UNINST_KEY}" "InstallLocation"

    ${If} $ExistingInstDir == ""
        ReadRegStr $0 ${UNINST_ROOT_KEY} "${UNINST_KEY}" "UninstallString"
        ${If} $0 != ""
            Push $0
            Call ExtractInstDirFromUninstallString
            Pop $ExistingInstDir
        ${EndIf}
    ${EndIf}

    ${If} $ExistingInstDir != ""
        Push $ExistingInstDir
        Call TrimTrailingBackslash
        Pop $ExistingInstDir
    ${EndIf}

    ${If} $InstalledVersion != ""
    ${OrIf} $ExistingInstDir != ""
        StrCpy $IsExistingInstall "1"
    ${EndIf}

    # If no RogueMonkey install exists yet, check for a legacy RequestMonkey installation to replace seamlessly.
    ${If} $IsExistingInstall == "0"
        ReadRegStr $LegacyVersion ${UNINST_ROOT_KEY} "${LEGACY_UNINST_KEY}" "DisplayVersion"
        ReadRegStr $LegacyInstDir ${UNINST_ROOT_KEY} "${LEGACY_UNINST_KEY}" "InstallLocation"
        ${If} $LegacyInstDir == ""
            ReadRegStr $0 ${UNINST_ROOT_KEY} "${LEGACY_UNINST_KEY}" "UninstallString"
            ${If} $0 != ""
                Push $0
                Call ExtractInstDirFromUninstallString
                Pop $LegacyInstDir
            ${EndIf}
        ${EndIf}
        ${If} $LegacyInstDir != ""
            Push $LegacyInstDir
            Call TrimTrailingBackslash
            Pop $LegacyInstDir
        ${EndIf}
        ${If} $LegacyVersion != ""
        ${OrIf} $LegacyInstDir != ""
            StrCpy $LegacyDetected "1"
        ${EndIf}
    ${EndIf}

    # Pre-fill $INSTDIR with the existing RogueMonkey install location unless /D=... was explicitly passed.
    ${If} $ExistingInstDir != ""
    ${AndIf} $INSTDIR == "${DEFAULT_INSTDIR}"
        StrCpy $INSTDIR $ExistingInstDir
    ${EndIf}

    ${If} $IsExistingInstall == "0"
        ${If} $LegacyDetected == "1"
            StrCpy $InstallMode "migrate"
            StrCpy $WelcomeTitle "Upgrade ${LEGACY_PRODUCTNAME} to ${INFO_PRODUCTNAME}"
            ${If} $LegacyVersion != ""
                StrCpy $WelcomeText "An existing installation of ${LEGACY_PRODUCTNAME} (v$LegacyVersion) was detected.$\r$\n$\r$\nSetup will upgrade it to ${INFO_PRODUCTNAME} v${INFO_PRODUCTVERSION} and clean up legacy shortcuts and files. Your settings, environments, and workspaces will be preserved and migrated automatically.$\r$\n$\r$\nClick Next to continue."
            ${Else}
                StrCpy $WelcomeText "An existing installation of ${LEGACY_PRODUCTNAME} was detected.$\r$\n$\r$\nSetup will upgrade it to ${INFO_PRODUCTNAME} v${INFO_PRODUCTVERSION} and clean up legacy shortcuts and files. Your settings, environments, and workspaces will be preserved and migrated automatically.$\r$\n$\r$\nClick Next to continue."
            ${EndIf}
        ${Else}
            StrCpy $InstallMode "fresh"
            StrCpy $WelcomeTitle "Welcome to ${INFO_PRODUCTNAME} ${INFO_PRODUCTVERSION}"
            StrCpy $WelcomeText "Setup will install ${INFO_PRODUCTNAME} ${INFO_PRODUCTVERSION} on your computer.$\r$\n$\r$\nClick Next to continue."
        ${EndIf}
    ${ElseIf} $InstalledVersion == ""
        StrCpy $InstallMode "upgrade"
        StrCpy $WelcomeTitle "Upgrade ${INFO_PRODUCTNAME} to ${INFO_PRODUCTVERSION}"
        StrCpy $WelcomeText "An existing installation of ${INFO_PRODUCTNAME} was detected.$\r$\n$\r$\nSetup will update it in-place to v${INFO_PRODUCTVERSION}. Your settings, environments, and workspaces will be preserved.$\r$\n$\r$\nClick Next to continue."
    ${Else}
        ${VersionCompare} "${INFO_PRODUCTVERSION}" "$InstalledVersion" $0
        ${If} $0 == 1
            StrCpy $InstallMode "upgrade"
            StrCpy $WelcomeTitle "Upgrade ${INFO_PRODUCTNAME} to ${INFO_PRODUCTVERSION}"
            StrCpy $WelcomeText "An existing installation of ${INFO_PRODUCTNAME} (v$InstalledVersion) was detected.$\r$\n$\r$\nSetup will upgrade it in-place to v${INFO_PRODUCTVERSION}. Your settings, environments, and workspaces will be preserved.$\r$\n$\r$\nClick Next to continue."
        ${ElseIf} $0 == 0
            StrCpy $InstallMode "reinstall"
            StrCpy $WelcomeTitle "Reinstall ${INFO_PRODUCTNAME} ${INFO_PRODUCTVERSION}"
            StrCpy $WelcomeText "${INFO_PRODUCTNAME} v$InstalledVersion is already installed on your computer.$\r$\n$\r$\nSetup will reinstall/repair it in-place without deleting your settings, environments, or workspaces.$\r$\n$\r$\nClick Next to continue."
        ${Else}
            StrCpy $InstallMode "downgrade"
            ${IfNot} ${Silent}
                MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 \
                    "A newer version of ${INFO_PRODUCTNAME} (v$InstalledVersion) is already installed.$\r$\n$\r$\nDo you want to downgrade to v${INFO_PRODUCTVERSION}?$\r$\n$\r$\nYour settings, environments, and workspaces will be preserved." \
                    IDYES downgrade_confirmed
                Quit
                downgrade_confirmed:
            ${EndIf}
            StrCpy $WelcomeTitle "Downgrade ${INFO_PRODUCTNAME} to ${INFO_PRODUCTVERSION}"
            StrCpy $WelcomeText "A newer version of ${INFO_PRODUCTNAME} (v$InstalledVersion) is currently installed.$\r$\n$\r$\nSetup will replace it in-place with v${INFO_PRODUCTVERSION}. Your settings, environments, and workspaces will be preserved.$\r$\n$\r$\nClick Next to continue."
        ${EndIf}
    ${EndIf}
FunctionEnd

Section
    !insertmacro wails.setShellContext

    ${If} $InstallMode == "migrate"
        DetailPrint "Upgrading legacy ${LEGACY_PRODUCTNAME} to ${INFO_PRODUCTNAME} v${INFO_PRODUCTVERSION} in $INSTDIR..."
    ${ElseIf} $InstallMode == "upgrade"
        ${If} $InstalledVersion != ""
            DetailPrint "Upgrading ${INFO_PRODUCTNAME} from v$InstalledVersion to v${INFO_PRODUCTVERSION} in $INSTDIR..."
        ${Else}
            DetailPrint "Updating existing ${INFO_PRODUCTNAME} installation to v${INFO_PRODUCTVERSION} in $INSTDIR..."
        ${EndIf}
    ${ElseIf} $InstallMode == "reinstall"
        DetailPrint "Reinstalling ${INFO_PRODUCTNAME} v${INFO_PRODUCTVERSION} in $INSTDIR..."
    ${ElseIf} $InstallMode == "downgrade"
        DetailPrint "Downgrading ${INFO_PRODUCTNAME} from v$InstalledVersion to v${INFO_PRODUCTVERSION} in $INSTDIR..."
    ${Else}
        DetailPrint "Installing ${INFO_PRODUCTNAME} v${INFO_PRODUCTVERSION} to $INSTDIR..."
    ${EndIf}

    Call EnsureAppNotRunning

    !insertmacro wails.webview2runtime

    SetOutPath $INSTDIR

    !insertmacro wails.files

    CreateShortcut "$SMPROGRAMS\${INFO_PRODUCTNAME}.lnk" "$INSTDIR\${PRODUCT_EXECUTABLE}" "" "$INSTDIR\${PRODUCT_EXECUTABLE}" 0
    CreateShortCut "$DESKTOP\${INFO_PRODUCTNAME}.lnk" "$INSTDIR\${PRODUCT_EXECUTABLE}" "" "$INSTDIR\${PRODUCT_EXECUTABLE}" 0

    !insertmacro wails.associateFiles
    !insertmacro wails.associateCustomProtocols

    !insertmacro wails.writeUninstaller

    # Persist InstallLocation so future in-place upgrades detect custom paths cleanly.
    SetRegView 64
    WriteRegStr ${UNINST_ROOT_KEY} "${UNINST_KEY}" "InstallLocation" "$INSTDIR"

    # Clean up legacy RequestMonkey binaries, shortcuts, and Uninstall entry while preserving
    # %APPDATA%\RequestMonkey\config.json (auto-migrated on first launch) and user workspaces.
    ${If} $LegacyDetected == "1"
        DetailPrint "Cleaning up legacy ${LEGACY_PRODUCTNAME} shortcuts and installation files..."
        Delete "$SMPROGRAMS\${LEGACY_PRODUCTNAME}.lnk"
        Delete "$DESKTOP\${LEGACY_PRODUCTNAME}.lnk"

        ${If} $LegacyInstDir != ""
            Delete "$LegacyInstDir\${LEGACY_EXECUTABLE}"
            ${If} $LegacyInstDir != $INSTDIR
                Delete "$LegacyInstDir\uninstall.exe"
                RMDir "$LegacyInstDir"
            ${EndIf}
        ${EndIf}

        SetRegView 64
        DeleteRegKey ${UNINST_ROOT_KEY} "${LEGACY_UNINST_KEY}"
    ${EndIf}

    # Notify Windows Shell so updated exe/shortcut icons replace any cached icons on upgrades.
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
SectionEnd

Section "uninstall"
    !insertmacro wails.setShellContext

    Call un.EnsureAppNotRunning

    RMDir /r "$AppData\${PRODUCT_EXECUTABLE}" # Remove the WebView2 DataPath

    RMDir /r $INSTDIR

    Delete "$SMPROGRAMS\${INFO_PRODUCTNAME}.lnk"
    Delete "$DESKTOP\${INFO_PRODUCTNAME}.lnk"

    !insertmacro wails.unassociateFiles
    !insertmacro wails.unassociateCustomProtocols

    !insertmacro wails.deleteUninstaller

    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
SectionEnd
