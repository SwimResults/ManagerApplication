const {app, BrowserWindow, ipcMain, dialog, Menu, nativeTheme, powerSaveBlocker, screen} = require('electron/main')
const path = require('node:path')
const fs = require('node:fs')
const dgram = require('node:dgram')
const express = require('express')
const {SettingsStore, writeJsonAtomic} = require('./electron/json-store')
const {SleepBlocker} = require('./electron/sleep-blocker')
const {listen, serverErrorTexts} = require('./electron/http-server')
const {openFileInLastFolder} = require('./electron/open-file')

let SerialPort = null
try {
    ({SerialPort} = require('serialport'))
} catch (error) {
    console.warn('[MainProcess] serialport dependency not found. Serial COM feature is disabled.', error)
}

const HTTP_PORT = 3000
// window/taskbar icon on Windows and Linux (macOS uses the bundle's .icns)
const APP_ICON = path.join(__dirname, 'electron', 'icons', 'icon.png')

// === SHARED STATE STORE IN MAIN PROCESS ===
// This is the single source of truth for all renderer processes
const sharedState = {
  currentHeat: {
    event: 0,
    heat: 0,
    distance: 0,
    laps: 0,
    style: '',
    runningTime: -1,
    competitors: []
  },
  state: 'NOT_RUNNING', // RUNNING, READY, NOT_RUNNING
  displayModel: null, // DisplayModel from the main window, see display:update-model
  displayScenes: {}, // manual scene per display profile id ({scene, since}); not persisted
  algeState: 'DISCONNECTED', // CONNECTED, DISCONNECTED
    udpActive: false,
    viewMode: 'simple', // simple, advanced, expert
    theme: 'system', // system, light, dark
    omegaSettings: {
        selectedPortPath: '',
        baudRate: 9600,
        dataBits: 8,
        stopBits: 1,
        parity: 'none',
        lapIntervalMeters: 100,
        parserMode: 'OSM6'
    },
    omegaOutputSettings: null // set by loadPersistedOmegaOutputSettings, see the serial output section
};

const SETTINGS_FILE_NAME = 'settings.json';

const serialState = {
    port: null,
    transmissionBuffer: [],
    status: {
        isListening: false,
        portPath: null,
        error: null
    }
};

function getSettingsPath() {
    return path.join(app.getPath('userData'), SETTINGS_FILE_NAME);
}

let settingsStore = null;

function getSettingsStore() {
    settingsStore ??= new SettingsStore(getSettingsPath());
    return settingsStore;
}

function readSettingsFile() {
    try {
        return getSettingsStore().read();
    } catch (error) {
        console.warn('[MainProcess] Failed to read settings file:', error);
        return {};
    }
}

function writeSettingsFile(updater) {
    return getSettingsStore().update(updater);
}

function normalizeOmegaSettings(settings) {
    const normalized = {
        selectedPortPath: '',
        baudRate: 9600,
        dataBits: 8,
        stopBits: 1,
        parity: 'none',
        lapIntervalMeters: 100,
        parserMode: 'OSM6'
    };

    if (!settings || typeof settings !== 'object') {
        return normalized;
    }

    if (typeof settings.selectedPortPath === 'string') {
        normalized.selectedPortPath = settings.selectedPortPath;
    }

    const baudRate = Number(settings.baudRate);
    if (Number.isFinite(baudRate) && baudRate > 0) {
        normalized.baudRate = Math.floor(baudRate);
    }

    if ([5, 6, 7, 8].includes(Number(settings.dataBits))) {
        normalized.dataBits = Number(settings.dataBits);
    }

    if ([1, 2].includes(Number(settings.stopBits))) {
        normalized.stopBits = Number(settings.stopBits);
    }

    if (['none', 'even', 'odd', 'mark', 'space'].includes(settings.parity)) {
        normalized.parity = settings.parity;
    }

    const lapIntervalMeters = Number(settings.lapIntervalMeters);
    if (Number.isFinite(lapIntervalMeters) && lapIntervalMeters > 0) {
        normalized.lapIntervalMeters = Math.floor(lapIntervalMeters);
    }

    if (['OSM6', 'UNT4'].includes(settings.parserMode)) {
        normalized.parserMode = settings.parserMode;
    }

    return normalized;
}

function loadPersistedViewMode() {
    try {
        const parsed = readSettingsFile();
        const mode = parsed?.viewMode;

        if (['simple', 'advanced', 'expert'].includes(mode)) {
            sharedState.viewMode = mode;
            console.log('[MainProcess] Restored persisted view mode:', mode);
        }
    } catch (error) {
        console.warn('[MainProcess] Failed to load persisted view mode:', error);
    }
}

const THEMES = ['system', 'light', 'dark'];

// Window background before the page paints; matches --page-bg in src/styles/_tokens.scss.
function themeBackgroundColor() {
    return nativeTheme.shouldUseDarkColors ? '#17181b' : '#f6f7f9';
}

function loadPersistedTheme() {
    try {
        const theme = readSettingsFile()?.theme;
        if (THEMES.includes(theme)) {
            sharedState.theme = theme;
            console.log('[MainProcess] Restored persisted theme:', theme);
        }
    } catch (error) {
        console.warn('[MainProcess] Failed to load persisted theme:', error);
    }
    // the renderer's prefers-color-scheme follows themeSource, so the CSS needs nothing else
    nativeTheme.themeSource = sharedState.theme;
}

function setTheme(theme) {
    if (!THEMES.includes(theme) || sharedState.theme === theme) {
        return;
    }
    console.log('[MainProcess] Updating theme:', theme);
    sharedState.theme = theme;
    nativeTheme.themeSource = theme;
    try {
        writeSettingsFile(current => ({...current, theme}));
    } catch (error) {
        console.warn('[MainProcess] Failed to persist theme:', error);
    }
    createApplicationMenu();
}

function loadPersistedOmegaSettings() {
    try {
        const parsed = readSettingsFile();
        sharedState.omegaSettings = normalizeOmegaSettings(parsed?.omegaSettings);
        console.log('[MainProcess] Restored persisted omega settings');
    } catch (error) {
        console.warn('[MainProcess] Failed to load persisted omega settings:', error);
    }
}

function persistViewMode(mode) {
    try {
        writeSettingsFile(current => ({
            ...current,
            viewMode: mode
        }));
    } catch (error) {
        console.warn('[MainProcess] Failed to persist view mode:', error);
    }
}

function persistOmegaSettings(settings) {
    try {
        writeSettingsFile(current => ({
            ...current,
            omegaSettings: normalizeOmegaSettings(settings)
        }));
    } catch (error) {
        console.warn('[MainProcess] Failed to persist omega settings:', error);
    }
}

function setViewMode(mode) {
    const allowedModes = ['simple', 'advanced', 'expert'];
    if (!allowedModes.includes(mode)) {
        return false;
    }

    if (sharedState.viewMode !== mode) {
        console.log('[MainProcess] Updating view mode:', mode);
        sharedState.viewMode = mode;
        persistViewMode(mode);
        createApplicationMenu();
        BrowserWindow.getAllWindows().forEach(window => {
            window.webContents.send('view-mode:changed', mode);
        });
    }

    return true;
}

function setOmegaSettings(settings) {
    const normalized = normalizeOmegaSettings({
        ...sharedState.omegaSettings,
        ...settings
    });

    if (JSON.stringify(sharedState.omegaSettings) !== JSON.stringify(normalized)) {
        console.log('[MainProcess] Updating omega settings');
        sharedState.omegaSettings = normalized;
        persistOmegaSettings(normalized);
        BrowserWindow.getAllWindows().forEach(window => {
            window.webContents.send('omega-settings:changed', normalized);
        });
    }

    return true;
}

function createApplicationMenu() {
    const viewModeMenuItems = [
        {
            label: 'Simple',
            type: 'radio',
            checked: sharedState.viewMode === 'simple',
            click: () => setViewMode('simple')
        },
        {
            label: 'Advanced',
            type: 'radio',
            checked: sharedState.viewMode === 'advanced',
            click: () => setViewMode('advanced')
        },
        {
            label: 'Expert',
            type: 'radio',
            checked: sharedState.viewMode === 'expert',
            click: () => setViewMode('expert')
        }
    ];

    const themeMenuItems = [
        {label: 'System', value: 'system'},
        {label: 'Light', value: 'light'},
        {label: 'Dark', value: 'dark'}
    ].map(item => ({
        label: item.label,
        type: 'radio',
        checked: sharedState.theme === item.value,
        click: () => setTheme(item.value)
    }));

    const template = [
        ...(process.platform === 'darwin' ? [{
            label: app.name,
            submenu: [
                { role: 'about' },
                { type: 'separator' },
                { role: 'services' },
                { type: 'separator' },
                { role: 'hide' },
                { role: 'hideOthers' },
                { role: 'unhide' },
                { type: 'separator' },
                { role: 'quit' }
            ]
        }] : []),
        {
            label: 'File',
            submenu: [
                process.platform === 'darwin' ? { role: 'close' } : { role: 'quit' }
            ]
        },
        {
            label: 'Edit',
            submenu: [
                { role: 'undo' },
                { role: 'redo' },
                { type: 'separator' },
                { role: 'cut' },
                { role: 'copy' },
                { role: 'paste' },
                ...(process.platform === 'darwin' ? [
                    { role: 'pasteAndMatchStyle' },
                    { role: 'delete' },
                    { role: 'selectAll' }
                ] : [
                    { role: 'delete' },
                    { type: 'separator' },
                    { role: 'selectAll' }
                ])
            ]
        },
        {
            label: 'View',
            submenu: [
                {
                    label: 'View Mode',
                    submenu: viewModeMenuItems
                },
                {
                    label: 'Theme',
                    submenu: themeMenuItems
                },
                { type: 'separator' },
                { role: 'reload' },
                { role: 'forceReload' },
                { role: 'toggleDevTools' },
                { type: 'separator' },
                { role: 'resetZoom' },
                { role: 'zoomIn' },
                { role: 'zoomOut' },
                { type: 'separator' },
                { role: 'togglefullscreen' }
            ]
        },
        {
            label: 'Window',
            submenu: [
                { role: 'minimize' },
                { role: 'zoom' },
                ...(process.platform === 'darwin' ? [
                    { type: 'separator' },
                    { role: 'front' },
                    { type: 'separator' },
                    { role: 'window' }
                ] : [
                    { role: 'close' }
                ])
            ]
        }
    ];

    const menu = Menu.buildFromTemplate(template);
    Menu.setApplicationMenu(menu);
}

function broadcastSerialStatus() {
    BrowserWindow.getAllWindows().forEach(window => {
        window.webContents.send('serial:status', serialState.status)
    })
}

function translateSerialByte(byte) {
    switch (byte) {
        case 0x01:
            return '[SOH]'
        case 0x02:
            return '[STX]'
        case 0x04:
            return '[EOT]'
        case 0x08:
            return '[HOME]'
        case 0x10:
            return '[LF]'
        case 0x12:
            return '[DC2]'
        case 0x14:
            return '[DC4]'
        case 0x20:
            return '¬'
        default:
            return String.fromCharCode(byte)
    }
}

function formatSerialTransmission(buffer) {
    return buffer
        .filter(byte => byte !== 0x0A && byte !== 0x0D)
        .map(byte => translateSerialByte(byte))
        .join('')
}

function formatHexDump(buffer, bytesPerLine = 16) {
    const lines = []

    for (let i = 0; i < buffer.length; i += bytesPerLine) {
        const chunk = buffer.subarray(i, i + bytesPerLine)
        const offset = i.toString(16).padStart(4, '0')
        const hex = Array.from(chunk)
            .map(byte => byte.toString(16).padStart(2, '0'))
            .join(' ')
        lines.push(`${offset}: ${hex}`)
    }

    return lines.join('\n')
}

function broadcastSerialMessage(data) {
    const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data)
    const transmissionBytes = Array.from(buffer)

    const payload = {
        message: formatSerialTransmission(transmissionBytes),
        hexDump: formatHexDump(buffer),
        bytes: transmissionBytes,
        byteLength: buffer.length,
        timestamp: new Date().toISOString()
    }

    BrowserWindow.getAllWindows().forEach(window => {
        window.webContents.send('serial:message', payload)
    })
}

function broadcastSerialError(message) {
    BrowserWindow.getAllWindows().forEach(window => {
        window.webContents.send('serial:error', message)
    })
}

function resetSerialTransmissionBuffer() {
    serialState.transmissionBuffer = []
}

function finalizeSerialTransmission() {
    if (serialState.transmissionBuffer.length === 0) {
        return
    }

    broadcastSerialMessage(Buffer.from(serialState.transmissionBuffer))
    resetSerialTransmissionBuffer()
}

function handleSerialByte(byte) {
    if (byte === 0x0A || byte === 0x0D) {
        return
    }

    serialState.transmissionBuffer.push(byte)

    if (byte === 0x04) {
        finalizeSerialTransmission()
    }
}

function updateSerialStatus(partialStatus) {
    serialState.status = {
        ...serialState.status,
        ...partialStatus
    }
    broadcastSerialStatus()
    updateSleepBlocker()
}

function normalizeSerialConfig(config) {
    if (!config || typeof config !== 'object') {
        throw new Error('Invalid serial configuration payload.')
    }

    const path = typeof config.path === 'string' ? config.path.trim() : ''
    const baudRate = Number(config.baudRate)
    const dataBits = Number(config.dataBits)
    const stopBits = Number(config.stopBits)
    const parity = typeof config.parity === 'string' ? config.parity : 'none'

    const validDataBits = [5, 6, 7, 8]
    const validStopBits = [1, 2]
    const validParity = ['none', 'even', 'odd', 'mark', 'space']

    if (!path) {
        throw new Error('A serial port path must be selected.')
    }

    if (!Number.isInteger(baudRate) || baudRate <= 0) {
        throw new Error('Baud rate must be a positive integer.')
    }

    if (!validDataBits.includes(dataBits)) {
        throw new Error('Unsupported data bits value.')
    }

    if (!validStopBits.includes(stopBits)) {
        throw new Error('Unsupported stop bits value.')
    }

    if (!validParity.includes(parity)) {
        throw new Error('Unsupported parity value.')
    }

    return {
        path,
        baudRate,
        dataBits,
        stopBits,
        parity
    }
}

function closeSerialPort() {
    return new Promise(resolve => {
        if (!serialState.port) {
            resetSerialTransmissionBuffer()
            updateSerialStatus({
                isListening: false,
                portPath: null,
                error: null
            })
            resolve({success: true})
            return
        }

        const currentPort = serialState.port
        serialState.port = null

        if (!currentPort.isOpen) {
            resetSerialTransmissionBuffer()
            updateSerialStatus({
                isListening: false,
                portPath: null,
                error: null
            })
            resolve({success: true})
            return
        }

        currentPort.close(error => {
            resetSerialTransmissionBuffer()
            if (error) {
                const message = error.message || 'Failed to close serial port.'
                updateSerialStatus({
                    isListening: false,
                    portPath: null,
                    error: message
                })
                broadcastSerialError(message)
                resolve({success: false, error: message})
                return
            }

            updateSerialStatus({
                isListening: false,
                portPath: null,
                error: null
            })
            resolve({success: true})
        })
    })
}

async function startSerialListener(config) {
    if (!SerialPort) {
        return {success: false, error: 'serialport package is not available.'}
    }

    let normalizedConfig
    try {
        normalizedConfig = normalizeSerialConfig(config)
    } catch (error) {
        const message = error.message || 'Invalid serial configuration.'
        updateSerialStatus({error: message})
        return {success: false, error: message}
    }

    if (serialState.port) {
        const stopResult = await closeSerialPort()
        if (!stopResult.success) {
            return stopResult
        }
    }

    return new Promise(resolve => {
        try {
            const port = new SerialPort({
                ...normalizedConfig,
                autoOpen: false
            })

            serialState.port = port
            resetSerialTransmissionBuffer()

            port.on('data', data => {
                if (!data || data.length === 0) {
                    return
                }

                for (const byte of Buffer.from(data)) {
                    handleSerialByte(byte)
                }
            })

            port.on('error', error => {
                resetSerialTransmissionBuffer()
                const message = error.message || 'Serial port error.'
                updateSerialStatus({
                    isListening: false,
                    error: message
                })
                broadcastSerialError(message)
            })

            port.on('close', () => {
                serialState.port = null
                resetSerialTransmissionBuffer()
                updateSerialStatus({
                    isListening: false,
                    portPath: null
                })
            })

            port.open(error => {
                if (error) {
                    const message = error.message || 'Failed to open serial port.'
                    serialState.port = null
                    updateSerialStatus({
                        isListening: false,
                        portPath: null,
                        error: message
                    })
                    broadcastSerialError(message)
                    resolve({success: false, error: message})
                    return
                }

                updateSerialStatus({
                    isListening: true,
                    portPath: normalizedConfig.path,
                    error: null
                })
                resolve({success: true})
            })
        } catch (error) {
            const message = error.message || 'Failed to start serial listener.'
            serialState.port = null
            updateSerialStatus({
                isListening: false,
                portPath: null,
                error: message
            })
            broadcastSerialError(message)
            resolve({success: false, error: message})
        }
    })
}

// === SERIAL OUTPUT (OMEGA OSM6 sender) ===
// A second, write-only port, independent of the input port above, so one machine can send
// OSM6 to another (null-modem cable). The renderer encodes the frames (osm6-encoder.functions.ts);
// this only writes bytes. Anything received on this port is ignored.

const serialOutputState = {
    port: null,
    status: {
        isOpen: false,
        portPath: null,
        error: null
    }
};

const DEFAULT_OMEGA_OUTPUT_SETTINGS = {
    portPath: '',
    baudRate: 9600,
    dataBits: 8,
    stopBits: 1,
    parity: 'none'
};

function normalizeOmegaOutputSettings(settings) {
    const normalized = {...DEFAULT_OMEGA_OUTPUT_SETTINGS};
    if (!settings || typeof settings !== 'object') {
        return normalized;
    }
    if (typeof settings.portPath === 'string') {
        normalized.portPath = settings.portPath;
    }
    const baudRate = Number(settings.baudRate);
    if (Number.isFinite(baudRate) && baudRate > 0) {
        normalized.baudRate = Math.floor(baudRate);
    }
    if ([5, 6, 7, 8].includes(Number(settings.dataBits))) {
        normalized.dataBits = Number(settings.dataBits);
    }
    if ([1, 2].includes(Number(settings.stopBits))) {
        normalized.stopBits = Number(settings.stopBits);
    }
    if (['none', 'even', 'odd', 'mark', 'space'].includes(settings.parity)) {
        normalized.parity = settings.parity;
    }
    return normalized;
}

function loadPersistedOmegaOutputSettings() {
    try {
        sharedState.omegaOutputSettings = normalizeOmegaOutputSettings(readSettingsFile()?.omegaOutputSettings);
    } catch (error) {
        console.warn('[MainProcess] Failed to load persisted omega output settings:', error);
    }
}

function setOmegaOutputSettings(settings) {
    const normalized = normalizeOmegaOutputSettings({...sharedState.omegaOutputSettings, ...settings});
    if (JSON.stringify(sharedState.omegaOutputSettings) === JSON.stringify(normalized)) {
        return;
    }
    sharedState.omegaOutputSettings = normalized;
    try {
        writeSettingsFile(current => ({...current, omegaOutputSettings: normalized}));
    } catch (error) {
        console.warn('[MainProcess] Failed to persist omega output settings:', error);
    }
    broadcastToAll('omega-output:settings-changed', normalized);
}

function updateSerialOutputStatus(partialStatus) {
    serialOutputState.status = {...serialOutputState.status, ...partialStatus};
    broadcastToAll('serial-out:status', serialOutputState.status);
}

function closeSerialOutput() {
    return new Promise(resolve => {
        const port = serialOutputState.port;
        serialOutputState.port = null;
        if (!port || !port.isOpen) {
            updateSerialOutputStatus({isOpen: false, portPath: null, error: null});
            resolve({success: true});
            return;
        }
        port.close(error => {
            const message = error ? (error.message || 'Failed to close serial port.') : null;
            updateSerialOutputStatus({isOpen: false, portPath: null, error: message});
            resolve(message ? {success: false, error: message} : {success: true});
        });
    });
}

async function openSerialOutput(config) {
    if (!SerialPort) {
        return {success: false, error: 'serialport package is not available.'};
    }

    let normalizedConfig;
    try {
        normalizedConfig = normalizeSerialConfig(config);
    } catch (error) {
        const message = error.message || 'Invalid serial configuration.';
        updateSerialOutputStatus({error: message});
        return {success: false, error: message};
    }

    if (serialOutputState.port) {
        const closeResult = await closeSerialOutput();
        if (!closeResult.success) {
            return closeResult;
        }
    }

    return new Promise(resolve => {
        try {
            const port = new SerialPort({...normalizedConfig, autoOpen: false});
            serialOutputState.port = port;

            port.on('error', error => {
                updateSerialOutputStatus({error: error.message || 'Serial port error.'});
            });
            port.on('close', () => {
                if (serialOutputState.port === port) {
                    serialOutputState.port = null;
                    updateSerialOutputStatus({isOpen: false, portPath: null});
                }
            });

            port.open(error => {
                if (error) {
                    const message = error.message || 'Failed to open serial port.';
                    serialOutputState.port = null;
                    updateSerialOutputStatus({isOpen: false, portPath: null, error: message});
                    resolve({success: false, error: message});
                    return;
                }
                updateSerialOutputStatus({isOpen: true, portPath: normalizedConfig.path, error: null});
                resolve({success: true});
            });
        } catch (error) {
            const message = error.message || 'Failed to open serial port.';
            serialOutputState.port = null;
            updateSerialOutputStatus({isOpen: false, portPath: null, error: message});
            resolve({success: false, error: message});
        }
    });
}

function writeSerialOutput(bytes) {
    return new Promise(resolve => {
        const port = serialOutputState.port;
        if (!port || !port.isOpen) {
            resolve({success: false, error: 'Output port is not open.'});
            return;
        }
        if (!Array.isArray(bytes) || bytes.length === 0 || !bytes.every(b => Number.isInteger(b) && b >= 0 && b <= 255)) {
            resolve({success: false, error: 'Invalid byte payload.'});
            return;
        }
        port.write(Buffer.from(bytes), error => {
            if (error) {
                const message = error.message || 'Failed to write to serial port.';
                updateSerialOutputStatus({error: message});
                resolve({success: false, error: message});
                return;
            }
            resolve({success: true});
        });
    });
}

// Notify all windows that state changed
// Not to the sender: it already has the value. Sending it back made the main window replace its heat with an older
// copy, which lost lane times that had arrived in between.
function broadcastStateChange(changeType, data, sender) {
  BrowserWindow.getAllWindows().forEach(window => {
    if (window.webContents !== sender) {
      window.webContents.send(`alge:state-changed:${changeType}`, data);
    }
  });
}

function startHttpServer() {
    const httpApp = express()
    const distPath = path.join(__dirname, 'dist/swim-results-manager/browser')

    // Serve static files from the dist folder
    httpApp.use(express.static(distPath))

    // Special handling for OAuth callback - redirect to hash-based route
    httpApp.get('/auth', (req, res) => {
        console.log('[HTTP Server] OAuth callback received:', req.url);
        // Preserve query parameters (code, state, etc.)
        const queryString = req.url.split('?')[1] || '';
        const redirectUrl = `/#/auth${queryString ? '?' + queryString : ''}`;
        console.log('[HTTP Server] Redirecting to:', redirectUrl);
        res.redirect(redirectUrl);
    });

    httpApp.get('/auth/logout', (req, res) => {
        console.log('[HTTP Server] Logout callback received');
        res.redirect('/#/auth/logout');
    });

    // Handle all other routes by serving index.html (for Angular routing)
    httpApp.get(/.*/, (req, res) => {
        res.sendFile(path.join(distPath, 'index.html'))
    })

    return listen(httpApp, HTTP_PORT)
}

let httpServer = null
let openingMainWindow = false
let mainWindow = null

/**
 * Shows the main window, or opens it. The server is started once and stays for the whole run. The port can't change,
 * because the login (Keycloak) only accepts this address.
 */
async function openMainWindow() {
    if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore()
        mainWindow.show()
        mainWindow.focus()
        return
    }
    if (openingMainWindow) return
    openingMainWindow = true
    try {
        while (!httpServer) {
            try {
                httpServer = await startHttpServer()
                console.log(`HTTP server listening on http://127.0.0.1:${HTTP_PORT}`)
            } catch (error) {
                console.error('[MainProcess] HTTP server could not be started:', error)
                const texts = serverErrorTexts(error, HTTP_PORT, app.getLocale())
                const {response} = await dialog.showMessageBox({
                    type: 'error',
                    title: texts.title,
                    message: texts.message,
                    detail: texts.detail,
                    buttons: [texts.retry, texts.quit],
                    defaultId: 0,
                    cancelId: 1
                })
                if (response === 1) {
                    app.quit()
                    return
                }
            }
        }
        createWindow()
    } finally {
        openingMainWindow = false
    }
}

const sleepBlocker = new SleepBlocker(powerSaveBlocker)
let liveTimingActive = false

function updateSleepBlocker() {
    sleepBlocker.update({
        displayOpen: displayWindows.size > 0,
        timing: liveTimingActive || sharedState.udpActive || serialState.status.isListening
    })
}

// the main window tells whether times are sent to SwimResults
ipcMain.on('live-timing:active', (event, active) => {
    liveTimingActive = active === true
    updateSleepBlocker()
})

function createWindow() {
    console.log('createWindow');

    const win = new BrowserWindow({
        width: 1280,
        height: 820,
        minWidth: 960,
        minHeight: 600,
        backgroundColor: themeBackgroundColor(),
        icon: APP_ICON,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false,
            webSecurity: false // TODO: implement cors properly
        },
        title: "SwimResults Manager"
    })

    mainWindow = win
    win.loadURL(`http://127.0.0.1:${HTTP_PORT}`)

    // the main window builds the display model; without it the displays would freeze, so close them too
    win.on('closed', () => {
        mainWindow = null
        // the sending of times and the UDP socket live in this window
        liveTimingActive = false
        sharedState.udpActive = false
        updateSleepBlocker()
        displayWindows.forEach(entry => {
            if (!entry.window.isDestroyed()) entry.window.close();
        });
    })

    // Open dev tools for debugging
    // win.webContents.openDevTools()

    //let socket = dgram.createSocket({ type: 'udp4', reuseAddr: true, reusePort: true });
    //socket.bind(26);
}

// IPC handlers
ipcMain.handle('dialog:openFile', async () => {
    return await openFileInLastFolder('import', {
        properties: ['openFile'],
        filters: [
            {name: 'All Files', extensions: ['*']}
        ]
    }, {show: options => dialog.showOpenDialog(options), readSettings: readSettingsFile, writeSettings: writeSettingsFile});
});

ipcMain.handle('app:get-version', async () => {
    return app.getVersion();
});

// === NEW REQUEST-RESPONSE PATTERN FOR STATE ===
// Renderers query the state instead of constantly receiving broadcasts

// Display configuration (docs/display.md): profile sets per meeting etc. in display-config.json (userData).
// The renderer validates and migrates (display-config.functions.ts); main only checks the envelope and persists.
const DISPLAY_CONFIG_FILE_NAME = 'display-config.json';
const DISPLAY_CONFIG_FORMAT = 'swimresults-display';
const DISPLAY_IMPORT_MAX_BYTES = 50 * 1024 * 1024;
const DISPLAY_EMBED_MAX_BYTES = 2 * 1024 * 1024;
const IMAGE_MIME_TYPES = {
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
    '.svg': 'image/svg+xml', '.webp': 'image/webp', '.bmp': 'image/bmp'
};

function getDisplayConfigPath() {
    return path.join(app.getPath('userData'), DISPLAY_CONFIG_FILE_NAME);
}

/** A profile set (export, old config file) with `profiles`, or the config file since version 2 with `meetings`. */
function isDisplayEnvelope(value) {
    return !!value && typeof value === 'object' && value.format === DISPLAY_CONFIG_FORMAT &&
        typeof value.version === 'number' &&
        (Array.isArray(value.profiles) || (!!value.meetings && typeof value.meetings === 'object' && !Array.isArray(value.meetings)));
}

/**
 * Replaces local image paths (absolute paths or file:// URLs) with data URLs, so an export works on another
 * machine. Images above DISPLAY_EMBED_MAX_BYTES stay as path and are reported.
 */
function embedLocalImages(value, warnings) {
    if (Array.isArray(value)) {
        return value.map(item => embedLocalImages(item, warnings));
    }
    if (value && typeof value === 'object') {
        const result = {};
        for (const [key, item] of Object.entries(value)) {
            result[key] = embedLocalImages(item, warnings);
        }
        return result;
    }
    if (typeof value !== 'string') {
        return value;
    }

    let filePath = null;
    if (value.startsWith('file://')) {
        try {
            filePath = require('node:url').fileURLToPath(value);
        } catch {
            return value;
        }
    } else if (path.isAbsolute(value)) {
        filePath = value;
    }
    const mime = filePath ? IMAGE_MIME_TYPES[path.extname(filePath).toLowerCase()] : null;
    if (!mime) {
        return value;
    }

    try {
        const stat = fs.statSync(filePath);
        if (!stat.isFile()) {
            return value;
        }
        if (stat.size > DISPLAY_EMBED_MAX_BYTES) {
            warnings.push(`${filePath}: larger than 2 MB, not embedded`);
            return value;
        }
        return `data:${mime};base64,${fs.readFileSync(filePath).toString('base64')}`;
    } catch (error) {
        warnings.push(`${filePath}: not readable (${error.message}), not embedded`);
        return value;
    }
}

// Before a display profile set is uploaded to the server (settings kind `display`): local images as data URLs.
ipcMain.handle('display:embed-images', async (event, value) => {
    const warnings = [];
    try {
        return {value: embedLocalImages(value, warnings), warnings};
    } catch (error) {
        return {value, warnings: [`images not embedded: ${error.message}`]};
    }
});

ipcMain.handle('display:get-config', async () => {
    try {
        const configPath = getDisplayConfigPath();
        if (!fs.existsSync(configPath)) {
            return null;
        }
        return JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    } catch (error) {
        console.warn('[MainProcess] Failed to read display config:', error);
        return null;
    }
});

ipcMain.handle('display:set-config', async (event, config) => {
    if (!isDisplayEnvelope(config)) {
        return {success: false, error: 'invalid display config'};
    }
    try {
        writeJsonAtomic(getDisplayConfigPath(), config);
    } catch (error) {
        console.error('[MainProcess] Failed to write display config:', error);
        return {success: false, error: error.message};
    }
    BrowserWindow.getAllWindows().forEach(window => {
        if (window.webContents.id !== event.sender.id) {
            window.webContents.send('display:config-changed');
        }
    });
    return {success: true};
});

// Start list rules (docs/lineup-rules.md) in lineup-rules.json (userData). The renderer validates
// (lineup-rule.functions.ts); main only checks the envelope and persists.
const LINEUP_RULES_FILE_NAME = 'lineup-rules.json';
const LINEUP_RULES_FORMAT = 'swimresults-lineup-rules';

function getLineupRulesPath() {
    return path.join(app.getPath('userData'), LINEUP_RULES_FILE_NAME);
}

ipcMain.handle('lineup-rules:get', async () => {
    try {
        const rulesPath = getLineupRulesPath();
        if (!fs.existsSync(rulesPath)) {
            return null;
        }
        return JSON.parse(fs.readFileSync(rulesPath, 'utf-8'));
    } catch (error) {
        console.warn('[MainProcess] Failed to read start list rules:', error);
        return null;
    }
});

ipcMain.handle('lineup-rules:set', async (event, file) => {
    if (!file || typeof file !== 'object' || file.format !== LINEUP_RULES_FORMAT ||
        typeof file.version !== 'number' || !Array.isArray(file.rules)) {
        return {success: false, error: 'invalid start list rules'};
    }
    try {
        writeJsonAtomic(getLineupRulesPath(), file);
    } catch (error) {
        console.error('[MainProcess] Failed to write start list rules:', error);
        return {success: false, error: error.message};
    }
    BrowserWindow.getAllWindows().forEach(window => {
        if (window.webContents.id !== event.sender.id) {
            window.webContents.send('lineup-rules:changed');
        }
    });
    return {success: true};
});

// Live timing requests that SwimResults doesn't have yet, in timing-queue.json (userData), so that they survive a restart
// (timing-queue.service.ts). Only the main window uses them.
function getTimingQueuePath() {
    return path.join(app.getPath('userData'), 'timing-queue.json');
}

ipcMain.handle('timing-queue:get', async () => {
    const queuePath = getTimingQueuePath();
    try {
        return fs.existsSync(queuePath) ? JSON.parse(fs.readFileSync(queuePath, 'utf-8')) : null;
    } catch (error) {
        console.error('[MainProcess] Failed to read the waiting times:', error);
        try {
            fs.renameSync(queuePath, `${queuePath}.broken-${Date.now()}`); // keep it, it's written again with the next time
        } catch (renameError) {
            console.error('[MainProcess] Failed to keep the broken file:', renameError);
        }
        return null;
    }
});

ipcMain.on('timing-queue:set', (event, content) => {
    try {
        writeJsonAtomic(getTimingQueuePath(), content);
    } catch (error) {
        console.error('[MainProcess] Failed to save the waiting times:', error);
    }
});

ipcMain.handle('display:export', async (event, {envelope, defaultName}) => {
    if (!isDisplayEnvelope(envelope)) {
        return {canceled: false, error: 'invalid export'};
    }
    const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
        defaultPath: path.join(app.getPath('documents'), `${(defaultName || 'anzeige').replace(/[\\/:*?"<>|]/g, '_')}.srdisplay`),
        filters: [{name: 'SwimResults Anzeige', extensions: ['srdisplay']}]
    });
    if (result.canceled || !result.filePath) {
        return {canceled: true};
    }
    try {
        const warnings = [];
        const embedded = embedLocalImages(envelope, warnings);
        fs.writeFileSync(result.filePath, JSON.stringify(embedded, null, 2), 'utf-8');
        return {canceled: false, filePath: result.filePath, warnings};
    } catch (error) {
        return {canceled: false, error: error.message};
    }
});

ipcMain.handle('display:import', async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const result = await openFileInLastFolder('display', {
        properties: ['openFile'],
        filters: [
            {name: 'SwimResults Anzeige', extensions: ['srdisplay', 'json']},
            {name: 'All Files', extensions: ['*']}
        ]
    }, {show: options => dialog.showOpenDialog(window, options), readSettings: readSettingsFile, writeSettings: writeSettingsFile});
    if (result.canceled || result.filePaths.length === 0) {
        return {canceled: true};
    }
    const filePath = result.filePaths[0];
    try {
        if (fs.statSync(filePath).size > DISPLAY_IMPORT_MAX_BYTES) {
            return {canceled: false, filePath, error: 'file too large'};
        }
        return {canceled: false, filePath, content: JSON.parse(fs.readFileSync(filePath, 'utf-8'))};
    } catch (error) {
        return {canceled: false, filePath, error: error.message};
    }
});

// Display model (docs/plans/display.md): built and pushed by the main window, read by display windows.
// Same notify-then-query pattern as alge:*; the sender is not notified (it already has the model).
ipcMain.on('display:update-model', (event, model) => {
    if (!model || (sharedState.displayModel && sharedState.displayModel.version === model.version)) {
        return;
    }
    sharedState.displayModel = model;
    BrowserWindow.getAllWindows().forEach(window => {
        if (window.webContents.id !== event.sender.id) {
            window.webContents.send('display:model-changed');
        }
    });
});

// Manual scene overrides per profile (the automatic flow is computed in every window from the model).
ipcMain.handle('display:set-scene', async (event, request) => {
    const profileId = request && typeof request.profileId === 'string' ? request.profileId : null;
    if (!profileId) {
        return {success: false, error: 'profileId missing'};
    }
    if (typeof request.scene === 'string' && request.scene) {
        sharedState.displayScenes[profileId] = {scene: request.scene, since: new Date().toISOString()};
    } else {
        delete sharedState.displayScenes[profileId];
    }
    BrowserWindow.getAllWindows().forEach(window => {
        if (window.webContents.id !== event.sender.id) {
            window.webContents.send('display:scene-changed');
        }
    });
    return {success: true};
});

ipcMain.handle('display:get-scenes', async () => {
    return sharedState.displayScenes;
});

ipcMain.handle('display:get-model', async () => {
    return sharedState.displayModel;
});

ipcMain.handle('alge:get-current-heat', async () => {
    console.log('[MainProcess] Returning current heat');
    return sharedState.currentHeat;
});

ipcMain.handle('alge:get-state', async () => {
    return sharedState.state;
});

ipcMain.handle('alge:get-alge-state', async () => {
    return sharedState.algeState;
});

ipcMain.handle('alge:get-udp-active', async () => {
    return sharedState.udpActive;
});

ipcMain.handle('view-mode:get', async () => {
    return sharedState.viewMode;
});

ipcMain.handle('view-mode:set', async (event, mode) => {
    const updated = setViewMode(mode);
    return {
      success: updated,
      viewMode: sharedState.viewMode
    };
});

ipcMain.handle('omega:get-settings', async () => {
    return sharedState.omegaSettings;
});

ipcMain.handle('omega:set-settings', async (event, settings) => {
    const updated = setOmegaSettings(settings);
    return {
        success: updated,
        settings: sharedState.omegaSettings
    };
});

ipcMain.handle('serial:list-ports', async () => {
    if (!SerialPort) {
        return []
    }

    try {
        return await SerialPort.list()
    } catch (error) {
        console.error('[MainProcess] Failed to list serial ports:', error)
        return []
    }
})

ipcMain.handle('serial:get-status', async () => {
    return serialState.status
})

ipcMain.handle('serial:start-listening', async (event, config) => {
    return await startSerialListener(config)
})

ipcMain.handle('serial:stop-listening', async () => {
    return await closeSerialPort()
})

ipcMain.handle('omega-output:get-settings', async () => sharedState.omegaOutputSettings)

ipcMain.handle('omega-output:set-settings', async (event, settings) => {
    setOmegaOutputSettings(settings);
    return sharedState.omegaOutputSettings;
})

ipcMain.handle('serial-out:get-status', async () => serialOutputState.status)

ipcMain.handle('serial-out:open', async (event, config) => openSerialOutput(config))

ipcMain.handle('serial-out:close', async () => closeSerialOutput())

ipcMain.handle('serial-out:write', async (event, bytes) => writeSerialOutput(bytes))

// === MAIN PROCESS UPDATES STATE ===
// Only the main window sends these (it parses the timing data); display windows follow.
// Only broadcast if the value actually changed

ipcMain.on('alge:update-current-heat', (event, heat) => {
    // For objects, compare key values to detect actual changes
    const heatChanged =
        JSON.stringify(sharedState.currentHeat) !== JSON.stringify(heat);

    if (heatChanged) {
        console.log('[MainProcess] Updating current heat:', heat.heat, heat.event);
        sharedState.currentHeat = heat;
        broadcastStateChange('heat', heat, event.sender);
    }
});

ipcMain.on('alge:update-state', (event, state) => {
    if (sharedState.state !== state) {
        console.log('[MainProcess] Updating state:', state);
        sharedState.state = state;
        broadcastStateChange('state', state, event.sender);
    }
});

ipcMain.on('alge:update-alge-state', (event, algeState) => {
    if (sharedState.algeState !== algeState) {
        console.log('[MainProcess] Updating alge state:', algeState);
        sharedState.algeState = algeState;
        broadcastStateChange('alge-state', algeState, event.sender);
    }
});

ipcMain.on('alge:update-udp-active', (event, active) => {
    if (sharedState.udpActive !== active) {
        console.log('[MainProcess] Updating UDP active:', active);
        sharedState.udpActive = active;
        updateSleepBlocker();
        broadcastStateChange('udp-active', active, event.sender);
    }
});

// Handler for creating a new display window
// --- Display windows (docs/plans/display.md step 7) ----------------------------------------------------------
// Each display window shows one profile (#/display/<profileId>) on one screen: windowed, fullscreen, or as a
// frameless pixel-exact window for LED walls. Open windows are tracked here and listed to the renderer.

/** windowId -> {window, profileId, screenId, fullscreen, pixel, title} */
const displayWindows = new Map();

function screenLabel(display, index) {
    const size = `${display.size.width}×${display.size.height}`;
    return display.label ? `${display.label} (${size})` : `Bildschirm ${index + 1} (${size})`;
}

function listScreens() {
    const primaryId = screen.getPrimaryDisplay().id;
    return screen.getAllDisplays().map((display, index) => ({
        id: display.id,
        index: index + 1,
        label: screenLabel(display, index),
        bounds: display.bounds,
        scaleFactor: display.scaleFactor,
        primary: display.id === primaryId
    }));
}

function listDisplayWindows() {
    return [...displayWindows.entries()].map(([windowId, entry]) => ({
        windowId,
        profileId: entry.profileId,
        screenId: entry.screenId,
        fullscreen: entry.fullscreen,
        pixel: !!entry.pixel,
        title: entry.title,
        bounds: entry.window.isDestroyed() ? null : entry.window.getBounds()
    }));
}

function broadcastToAll(channel, ...args) {
    BrowserWindow.getAllWindows().forEach(window => window.webContents.send(channel, ...args));
}

function displayUrl(profileId, pixel) {
    const route = profileId ? `/display/${encodeURIComponent(profileId)}` : '/display';
    return `http://127.0.0.1:${HTTP_PORT}/#${route}${pixel ? '?pixelWindow=1' : ''}`;
}

/**
 * options: {profileId?, screenId?, fullscreen?, title?, pixel?: {width, height, x, y}}
 * Pixel windows are frameless, exactly width×height at x/y on the screen, always on top.
 */
function createDisplayWindow(options = {}) {
    const displays = screen.getAllDisplays();
    const target = displays.find(d => d.id === options.screenId) || screen.getPrimaryDisplay();
    const pixel = options.pixel && options.pixel.width > 0 && options.pixel.height > 0 ? options.pixel : null;
    const common = {
        backgroundColor: '#000000', // the display is drawn on black
        icon: APP_ICON,
        title: options.title || 'SwimResults Anzeige',
        show: false,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false,
            webSecurity: false
        }
    };

    let window;
    if (pixel) {
        window = new BrowserWindow({
            ...common,
            x: target.bounds.x + Math.round(pixel.x || 0),
            y: target.bounds.y + Math.round(pixel.y || 0),
            width: Math.round(pixel.width),
            height: Math.round(pixel.height),
            frame: false,
            resizable: false,
            movable: false,
            hasShadow: false,
            enableLargerThanScreen: true,
            useContentSize: true,
            alwaysOnTop: true
        });
        window.setAlwaysOnTop(true, 'screen-saver');
        window.setMenuBarVisibility(false);
    } else {
        const width = Math.min(1400, target.workArea.width);
        const height = Math.min(800, target.workArea.height);
        window = new BrowserWindow({
            ...common,
            x: target.workArea.x + Math.round((target.workArea.width - width) / 2),
            y: target.workArea.y + Math.round((target.workArea.height - height) / 2),
            width,
            height
        });
        if (options.fullscreen) {
            window.setMenuBarVisibility(false);
        }
    }

    window.once('ready-to-show', () => {
        if (!pixel && options.fullscreen) {
            // macOS: "simple" fullscreen stays on the chosen screen and opens no new space
            if (process.platform === 'darwin') {
                window.setSimpleFullScreen(true);
            } else {
                window.setFullScreen(true);
            }
        }
        window.show();
    });

    const id = window.id;
    displayWindows.set(id, {
        window,
        profileId: options.profileId || null,
        screenId: target.id,
        fullscreen: !!options.fullscreen && !pixel,
        pixel,
        title: common.title
    });
    updateSleepBlocker();
    window.on('closed', () => {
        displayWindows.delete(id);
        updateSleepBlocker();
        broadcastToAll('display:windows-changed');
    });
    window.on('moved', () => {
        const entry = displayWindows.get(id);
        if (entry && !window.isDestroyed()) {
            entry.screenId = screen.getDisplayMatching(window.getBounds()).id;
            broadcastToAll('display:windows-changed');
        }
    });

    // load the display route directly, so the app knows from the start that this is a display window
    window.loadURL(displayUrl(options.profileId, !!pixel));
    broadcastToAll('display:windows-changed');
    return id;
}

ipcMain.handle('window:create-display', async (event, options) => {
    try {
        return {success: true, windowId: createDisplayWindow(options || {})};
    } catch (error) {
        console.error('Error creating display window:', error);
        return {success: false, error: error.message};
    }
});

ipcMain.handle('display:list-screens', async () => listScreens());

ipcMain.handle('display:list-windows', async () => listDisplayWindows());

ipcMain.handle('display:close-window', async (event, windowId) => {
    const entry = displayWindows.get(windowId);
    if (!entry) {
        return {success: false};
    }
    entry.window.close();
    return {success: true};
});

/** Switch an open window to another profile (hash navigation, no reload). Pixel windows are reopened instead. */
ipcMain.handle('display:set-window-profile', async (event, {windowId, profileId, title}) => {
    const entry = displayWindows.get(windowId);
    if (!entry || entry.window.isDestroyed()) {
        return {success: false};
    }
    entry.profileId = profileId;
    if (title) {
        entry.title = title;
        entry.window.setTitle(title);
    }
    const hash = `#/display/${encodeURIComponent(profileId)}${entry.pixel ? '?pixelWindow=1' : ''}`;
    await entry.window.webContents.executeJavaScript(`window.location.hash = ${JSON.stringify(hash)}; true`);
    broadcastToAll('display:windows-changed');
    return {success: true};
});

/** Shows the screen number big on every screen for a few seconds, to pick the right one. */
ipcMain.handle('display:identify-screens', async () => {
    listScreens().forEach(info => {
        const display = screen.getAllDisplays().find(d => d.id === info.id);
        const size = 260;
        const overlay = new BrowserWindow({
            x: display.bounds.x + Math.round((display.bounds.width - size) / 2),
            y: display.bounds.y + Math.round((display.bounds.height - size) / 2),
            width: size,
            height: size,
            frame: false,
            transparent: true,
            alwaysOnTop: true,
            focusable: false,
            skipTaskbar: true,
            resizable: false,
            hasShadow: false
        });
        overlay.setIgnoreMouseEvents(true);
        const html = `<html><body style="margin:0;display:flex;align-items:center;justify-content:center;height:100vh;` +
            `background:rgba(0,0,0,.75);color:#fff;font:700 180px system-ui;border-radius:24px">${info.index}</body></html>`;
        overlay.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
        setTimeout(() => {
            if (!overlay.isDestroyed()) overlay.close();
        }, 3000);
    });
    return {success: true};
});

function startApp() {
    loadPersistedViewMode();
    loadPersistedTheme();
    loadPersistedOmegaSettings();
    loadPersistedOmegaOutputSettings();

    // theme switched in the menu, or the OS changed while on "System"
    nativeTheme.on('updated', () => {
        BrowserWindow.getAllWindows()
            // display windows are drawn on black; they are not themed
            .filter(window => !displayWindows.has(window.id))
            .forEach(window => window.setBackgroundColor(themeBackgroundColor()));
    });

    // projector or LED wall plugged in or removed
    ['display-added', 'display-removed', 'display-metrics-changed'].forEach(name => {
        screen.on(name, () => broadcastToAll('display:screens-changed'));
    });
    createApplicationMenu();

    void openMainWindow()

    // macOS: click on the Dock icon
    app.on('activate', () => void openMainWindow())
}

// Only one running SRM: a second one would need the same port and write the same files. Starting it again shows the
// window of the first one.
if (app.requestSingleInstanceLock()) {
    app.on('second-instance', () => {
        if (app.isReady()) void openMainWindow()
    })
    app.whenReady().then(startApp)
} else {
    app.quit()
}

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        closeSerialPort()
        closeSerialOutput()
        app.quit()
    }
})
