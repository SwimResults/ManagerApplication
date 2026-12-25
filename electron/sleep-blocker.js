/**
 * Keeps the computer awake while it's needed: with an open display window the screens stay on too, during timing only
 * the computer stays awake and its screen may turn off. `blocker` is Electron's powerSaveBlocker.
 */
class SleepBlocker {
    constructor(blocker) {
        this.blocker = blocker;
        this.type = null;
        this.id = null;
    }

    update({displayOpen, timing}) {
        const type = displayOpen ? 'prevent-display-sleep' : timing ? 'prevent-app-suspension' : null;
        if (type === this.type) return;

        const previous = this.id;
        this.id = type ? this.blocker.start(type) : null;
        this.type = type;
        if (previous !== null) this.blocker.stop(previous);
        console.log('[MainProcess] Sleep:', type ?? 'allowed');
    }
}

module.exports = {SleepBlocker};
