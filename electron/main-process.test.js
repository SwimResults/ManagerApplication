// npm run test:scripts
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {SettingsStore, writeJsonAtomic} = require('./json-store');
const {SleepBlocker} = require('./sleep-blocker');
const {listen, serverErrorTexts} = require('./http-server');
const {openFileInLastFolder} = require('./open-file');

function tempStore(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'srm-'));
    t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
    return {dir, store: new SettingsStore(path.join(dir, 'settings.json'))};
}

test('settings: without a file they are empty, an update keeps the other values', t => {
    const {store} = tempStore(t);
    assert.deepStrictEqual(store.read(), {});
    store.update(s => ({...s, theme: 'dark'}));
    store.update(s => ({...s, viewMode: 'expert'}));
    assert.deepStrictEqual(store.read(), {theme: 'dark', viewMode: 'expert'});
});

for (const [name, broken] of [['half written', '{"theme": "da'], ['empty', ''], ['not an object', 'null']]) {
    test(`settings: a file that is ${name} is replaced by the copy and kept`, t => {
        const {dir, store} = tempStore(t);
        store.update(() => ({theme: 'dark'}));
        fs.writeFileSync(store.filePath, broken);

        assert.deepStrictEqual(store.read(), {theme: 'dark'});
        assert.deepStrictEqual(JSON.parse(fs.readFileSync(store.filePath, 'utf-8')), {theme: 'dark'});
        assert.strictEqual(fs.readdirSync(dir).filter(f => f.includes('.broken-')).length, 1);
    });
}

test('settings: the first read makes a copy of an existing file', t => {
    const {store} = tempStore(t);
    writeJsonAtomic(store.filePath, {theme: 'light'});
    store.read();
    fs.writeFileSync(store.filePath, '{');
    assert.deepStrictEqual(store.read(), {theme: 'light'});
});

test('settings: both files broken gives empty settings', t => {
    const {store} = tempStore(t);
    fs.writeFileSync(store.filePath, '{');
    fs.writeFileSync(store.backupPath, '{');
    assert.deepStrictEqual(store.read(), {});
});

test("settings: a file that can't be read right now is not overwritten", t => {
    const {store} = tempStore(t);
    fs.mkdirSync(store.filePath); // reading it gives an error other than "not found"
    assert.throws(() => store.update(() => ({theme: 'dark'})));
    assert.ok(fs.statSync(store.filePath).isDirectory());
});

test('sleep: blocked during timing, screens stay on with a display window', () => {
    const running = new Map();
    let nextId = 0; // Electron's first id is 0
    const blocker = new SleepBlocker({
        start: type => { running.set(nextId, type); return nextId++; },
        stop: id => running.delete(id)
    });
    const state = () => [...running.values()];

    blocker.update({displayOpen: false, timing: false});
    assert.deepStrictEqual(state(), []);
    blocker.update({displayOpen: false, timing: true});
    blocker.update({displayOpen: false, timing: true});
    assert.deepStrictEqual(state(), ['prevent-app-suspension']);
    blocker.update({displayOpen: true, timing: true});
    assert.deepStrictEqual(state(), ['prevent-display-sleep']);
    blocker.update({displayOpen: false, timing: true});
    assert.deepStrictEqual(state(), ['prevent-app-suspension']);
    blocker.update({displayOpen: false, timing: false});
    assert.deepStrictEqual(state(), []);
});

test('server: a port in use is reported, and works once it is free', async () => {
    const other = await listen((req, res) => res.end('other'), 0);
    const {port} = other.address();
    const error = await listen(() => {}, port).then(() => null, e => e);
    assert.strictEqual(error.code, 'EADDRINUSE');
    assert.match(serverErrorTexts(error, port, 'de-DE').detail, new RegExp(`Port\\) ${port}`));
    assert.match(serverErrorTexts(error, port, 'en-US').detail, new RegExp(`port ${port}`));

    await new Promise(resolve => other.close(resolve));
    const server = await listen((req, res) => res.end('srm'), port);
    assert.strictEqual(await (await fetch(`http://127.0.0.1:${port}`)).text(), 'srm');
    server.closeAllConnections();
    server.close();
});

test('open dialog: starts in the last folder, separate per dialog', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'srm-'));
    let settings = {theme: 'dark'};
    let answer;
    const shown = [];
    const io = {
        show: async options => { shown.push(options.defaultPath); return answer; },
        readSettings: () => settings,
        writeSettings: updater => { settings = updater(settings); }
    };
    answer = {canceled: true, filePaths: []};
    await openFileInLastFolder('import', {}, io);
    assert.deepStrictEqual(settings, {theme: 'dark'});

    answer = {canceled: false, filePaths: [path.join(dir, 'a.lef')]};
    assert.strictEqual(await openFileInLastFolder('import', {}, io), answer);
    await openFileInLastFolder('import', {}, io);
    await openFileInLastFolder('display', {}, io);
    assert.deepStrictEqual(shown, [undefined, undefined, dir, undefined]);
    assert.deepStrictEqual(settings, {theme: 'dark', lastFolders: {import: dir, display: dir}});

    fs.rmSync(dir, {recursive: true});
    await openFileInLastFolder('import', {}, io);
    assert.strictEqual(shown.at(-1), undefined);

    settings = {};
    const failing = {...io, writeSettings: () => { throw new Error('disk full'); }};
    assert.strictEqual(await openFileInLastFolder('import', {}, failing), answer);
});
