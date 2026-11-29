// Installe (ou met à jour) le widget Vinted Pro dans Scriptable.
const url = 'https://aymericbenoit1-dotcom.github.io/Vinted-dashboard/widgets/vinted-pro-widget.js';
const code = await new Request(url).loadString();
let fm = FileManager.iCloud();
try { fm.writeString(fm.joinPath(fm.documentsDirectory(), 'Vinted Pro.js'), code); }
catch (e) { fm = FileManager.local(); fm.writeString(fm.joinPath(fm.documentsDirectory(), 'Vinted Pro.js'), code); }
const a = new Alert(); a.title = 'Widget Vinted Pro installé'; a.message = 'Reviens à la liste des scripts : « Vinted Pro » y est.'; a.addAction('OK'); await a.present();
