// Texts of the Electron main process (#94). The main process cannot import src/i18n (ESM,
// bundled by Vite), so its few strings live here. Language: the one the page reports with its
// menu (the user's choice in the settings), before that app.getLocale().
// outside Electron (unit tests) require('electron') is the binary path, there is no app
const electron = require('electron');
const app = typeof electron === 'object' ? electron.app : null;

const TEXT = {
  en: {
    updateCancel: 'Cancel',
    updatePackageManager: 'Update using your package manager.',
    updateDisabled: 'Update checks are not configured for this build.',
    updateProtected: 'Commercial updates and reinstallation require the protected licence download service. Your current installation stays intact.',
    updateRenew: 'Newer versions require an optional renewal. Your installation stays intact.',
    updateAvailable: 'Update available',
    updateCurrent: 'Up to date',
    updateDownload: 'Download',
    updateReinstall: 'Download for reinstallation',
    updateVerified: 'Download verified',
    updateManual: 'Stop capture and quit LZ Scopes before installing manually. Then open the file. Make AppImages executable first.',
    updateReveal: 'Show file',
    updateOffline: 'Offline or timed out',
    updateFailed: 'Update failed',
    about: (n) => `About ${n}`,
    settings: 'Settings …',
    services: 'Services',
    hide: (n) => `Hide ${n}`,
    hideOthers: 'Hide Others',
    showAll: 'Show All',
    quit: (n) => `Quit ${n}`,
    output: 'LZ Scopes – Output',
    simulator: 'LZ Scopes – Shading Simulator',
    watchFolder: 'Watch export folder',
    mediaFile: 'Open file (ffmpeg: ProRes, DNxHR, 10 bit …)',
    mediaFilter: 'Video, stills and WAV',
    recordFolder: 'Recording folder',
    companionFolder: 'Folder of a Companion module',
    startFailed: 'Start failed:',
    startLocalFailed: (code, bridge, proxy) => `The local Scopes interface could not be opened (${code}). Local HTTP check: ${bridge}; browser route: ${proxy}. Restart Scopes; if the issue persists, include these details in your report. No network or security settings were changed.`,
    tvSize: (got, want) => `Size ${got} instead of ${want} bytes – file changed on the server?`,
    tvSha: 'SHA-256 does not match – file changed on the server? Not used.',
    tvInvalid: 'Invalid entry or source not allowed',
    tvRunning: 'already running',
    zipNone: 'not a ZIP file',
    zipEncrypted: 'encrypted ZIP',
    zipTrailing: 'ZIP with trailing sizes is not supported',
    zipMethod: (m) => `ZIP method ${m} is not supported`,
    zipSize: (n, want) => `unpacked ${n} instead of ${want} bytes`,
    zipCrc: 'CRC-32 does not match',
    rendererGone: 'The LZ Scopes window stopped unexpectedly.',
    rendererGoneDetail: (reason, code) => `Reason: ${reason} (exit code ${code}). Reload opens the page again. If it happens again, Help → Send Feedback … helps to find the cause.`,
    reload: 'Reload',
    quitApp: 'Quit',
  },
  de: {
    updateCancel: 'Abbrechen',
    updatePackageManager: 'Bitte über den Paketmanager aktualisieren.',
    updateDisabled: 'Updateprüfung für diesen Build nicht eingerichtet.',
    updateProtected: 'Kommerzielle Updates und Neuinstallation benötigen den geschützten Lizenz-Downloaddienst. Deine aktuelle Installation bleibt erhalten.',
    updateRenew: 'Neuere Versionen erfordern eine optionale Verlängerung. Deine Installation bleibt erhalten.',
    updateAvailable: 'Update verfügbar',
    updateCurrent: 'Auf dem neuesten Stand',
    updateDownload: 'Herunterladen',
    updateReinstall: 'Zur Neuinstallation laden',
    updateVerified: 'Download geprüft',
    updateManual: 'Beende laufende Aufnahmen und LZ Scopes vor der manuellen Installation. Öffne dann die Datei. AppImages vorher ausführbar machen.',
    updateReveal: 'Datei anzeigen',
    updateOffline: 'Offline oder Zeitüberschreitung',
    updateFailed: 'Aktualisierung fehlgeschlagen',
    about: (n) => `Über ${n}`,
    settings: 'Einstellungen …',
    services: 'Dienste',
    hide: (n) => `${n} ausblenden`,
    hideOthers: 'Andere ausblenden',
    showAll: 'Alle einblenden',
    quit: (n) => `${n} beenden`,
    output: 'LZ Scopes – Ausgabe',
    simulator: 'LZ Scopes – Shading-Simulator',
    watchFolder: 'Export-Ordner überwachen',
    mediaFile: 'Datei öffnen (ffmpeg: ProRes, DNxHR, 10 bit …)',
    mediaFilter: 'Video, Einzelbilder und WAV',
    recordFolder: 'Aufnahme-Ordner',
    companionFolder: 'Ordner eines Companion-Moduls',
    startFailed: 'Start fehlgeschlagen:',
    startLocalFailed: (code, bridge, proxy) => `Die lokale Scopes-Oberfläche konnte nicht geöffnet werden (${code}). Lokale HTTP-Prüfung: ${bridge}; Browserroute: ${proxy}. Starte Scopes erneut; falls der Fehler bleibt, gib diese Details in deiner Fehlermeldung an. Netzwerk- und Sicherheitseinstellungen wurden nicht verändert.`,
    tvSize: (got, want) => `Größe ${got} statt ${want} Bytes – Datei auf dem Server geändert?`,
    tvSha: 'SHA-256 stimmt nicht – Datei auf dem Server geändert? Nicht verwendet.',
    tvInvalid: 'Eintrag ungültig oder Quelle nicht erlaubt',
    tvRunning: 'läuft schon',
    zipNone: 'kein ZIP',
    zipEncrypted: 'verschlüsseltes ZIP',
    zipTrailing: 'ZIP mit nachgestellten Größen nicht unterstützt',
    zipMethod: (m) => `ZIP-Methode ${m} nicht unterstützt`,
    zipSize: (n, want) => `entpackt ${n} statt ${want} Bytes`,
    zipCrc: 'CRC-32 stimmt nicht',
    rendererGone: 'Das Fenster von LZ Scopes wurde unerwartet beendet.',
    rendererGoneDetail: (reason, code) => `Grund: ${reason} (Exit-Code ${code}). Neu laden öffnet die Seite wieder. Passiert es erneut, hilft Hilfe → Feedback senden … bei der Ursachensuche.`,
    reload: 'Neu laden',
    quitApp: 'Beenden',
  },
};

let current = '';
/** de or en: the page's language once known, else the system locale. */
const lang = () => {
  const l = current || (app?.isReady() ? app.getLocale() : '') || (typeof navigator === 'object' ? navigator.language : '') || '';
  return l.toLowerCase().startsWith('de') ? 'de' : 'en';
};
/** The page reports its UI language (with the menu model). */
const setLang = (l) => { if (l === 'de' || l === 'en') current = l; };
const text = (key, ...args) => { const v = TEXT[lang()][key]; return typeof v === 'function' ? v(...args) : v; };

module.exports = { text, setLang, lang, TEXT };
