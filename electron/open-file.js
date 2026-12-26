const fs = require('node:fs');
const path = require('node:path');

/**
 * Open dialog that starts in the folder used last. Since Electron 43 every dialog starts in "Downloads" unless it gets
 * a folder. `key` keeps the folders of different dialogs apart (settings.json, `lastFolders`).
 * `show(options)` opens the dialog, `readSettings()` and `writeSettings(updater)` are the settings file.
 */
async function openFileInLastFolder(key, options, {show, readSettings, writeSettings}) {
    const folder = readSettings().lastFolders?.[key];
    // a folder that is gone (USB stick, network drive) falls back to Electron's default
    const known = typeof folder === 'string' && fs.existsSync(folder);
    const result = await show(known ? {...options, defaultPath: folder} : options);
    if (!result.canceled && result.filePaths.length > 0) {
        const used = path.dirname(result.filePaths[0]);
        try {
            if (used !== folder) {
                writeSettings(settings => ({...settings, lastFolders: {...settings.lastFolders, [key]: used}}));
            }
        } catch (error) {
            console.warn('[MainProcess] Failed to save the last folder:', error); // the chosen file still counts
        }
    }
    return result;
}

module.exports = {openFileInLastFolder};
