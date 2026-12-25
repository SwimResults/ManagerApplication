const http = require('node:http');

/** Starts `handler` on the port of this computer. Rejects if that isn't possible, e.g. because the port is in use. */
function listen(handler, port) {
    return new Promise((resolve, reject) => {
        const server = http.createServer(handler);
        server.once('error', reject);
        server.listen(port, '127.0.0.1', () => {
            server.off('error', reject);
            resolve(server);
        });
    });
}

/** Texts of the message shown if the server can't start. */
function serverErrorTexts(error, port, locale) {
    // EACCES: Windows reserves whole ranges of ports, e.g. for Hyper-V
    const inUse = error?.code === 'EADDRINUSE' || error?.code === 'EACCES';
    if (locale?.toLowerCase().startsWith('de')) {
        return {
            title: 'SwimResults Manager',
            message: 'SwimResults Manager kann nicht starten',
            detail: inUse
                ? `Ein anderes Programm verwendet den Anschluss (Port) ${port}, den SwimResults Manager braucht. `
                    + 'Beende das andere Programm und versuche es erneut. Hilft das nicht, starte den Computer neu.'
                : `Der interne Server konnte nicht gestartet werden: ${error?.message ?? error}`,
            retry: 'Erneut versuchen',
            quit: 'Beenden'
        };
    }
    return {
        title: 'SwimResults Manager',
        message: "SwimResults Manager can't start",
        detail: inUse
            ? `Another program is using port ${port}, which SwimResults Manager needs. `
                + "Close the other program and try again. If that doesn't help, restart the computer."
            : `The internal server could not be started: ${error?.message ?? error}`,
        retry: 'Try again',
        quit: 'Quit'
    };
}

module.exports = {listen, serverErrorTexts};
