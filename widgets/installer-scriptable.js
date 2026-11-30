// Installe (ou met à jour) le widget Resold dans Scriptable.
const url = 'https://aymericbenoit1-dotcom.github.io/Vinted-dashboard/widgets/vinted-pro-widget.js';
const code = await new Request(url).loadString();
let fm = FileManager.iCloud();
try { fm.writeString(fm.joinPath(fm.documentsDirectory(), 'Resold.js'), code); }
catch (e) { fm = FileManager.local(); fm.writeString(fm.joinPath(fm.documentsDirectory(), 'Resold.js'), code); }
const a = new Alert(); a.title = 'Widget Resold installé'; a.message = 'Reviens à la liste des scripts : « Resold » y est.'; a.addAction('OK'); await a.present();
