const fs = require('node:fs');

/** Write via a temp file so a crash never leaves a half-written file. */
function writeJsonAtomic(filePath, data) {
    const tmp = `${filePath}.tmp`;
    const file = fs.openSync(tmp, 'w');
    try {
        fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf-8');
        fs.fsyncSync(file); // on the disk before the rename, else a power cut can leave an empty file
    } finally {
        fs.closeSync(file);
    }
    fs.renameSync(tmp, filePath);
}

/** The object in the file; null if there is no file, undefined if it's broken. Throws if it can't be read right now. */
function readObject(filePath) {
    let raw;
    try {
        raw = fs.readFileSync(filePath, 'utf-8');
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }
    try {
        const value = JSON.parse(raw);
        return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Settings in a JSON file with a copy next to it (`<file>.bak`). A broken file is kept as `<file>.broken-<time>` and
 * replaced by the copy.
 */
class SettingsStore {
    constructor(filePath) {
        this.filePath = filePath;
        this.backupPath = `${filePath}.bak`;
    }

    /** The settings, `{}` if there are none yet. Throws if the file can't be read right now. */
    read() {
        const settings = readObject(this.filePath);
        if (settings) {
            if (!fs.existsSync(this.backupPath)) this.writeBackup(settings);
            return settings;
        }
        if (settings === null) return {};

        console.error('[MainProcess] The settings file is broken, using the copy');
        fs.renameSync(this.filePath, `${this.filePath}.broken-${Date.now()}`);
        const backup = readObject(this.backupPath);
        if (!backup) return {};
        writeJsonAtomic(this.filePath, backup);
        return backup;
    }

    /** `updater` gets the current settings and returns the new ones. */
    update(updater) {
        const current = this.read(); // if this throws, nothing is overwritten
        const next = updater(current) ?? current;
        writeJsonAtomic(this.filePath, next);
        this.writeBackup(next);
        return next;
    }

    writeBackup(settings) {
        try {
            writeJsonAtomic(this.backupPath, settings);
        } catch (error) {
            console.warn('[MainProcess] Failed to write the copy of the settings:', error);
        }
    }
}

module.exports = {writeJsonAtomic, SettingsStore};
