' Lance mise-a-jour.ps1 sans aucune fenetre (le Planificateur de taches appelle ce fichier).
Dim dossier
dossier = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & dossier & "\mise-a-jour.ps1""", 0, False
