// The reading timer as plain data, so it can be tested and survive a reload.
//
// Everything is worked out from timestamps, never from counting ticks, so a sleeping tab,
// a throttled timer or a reload cannot make it drift. Only focus time counts as reading;
// pauses and breaks are tracked apart and never added to it.

export const DEFAULTS = { focus: 25, short: 5, long: 15, every: 4 };
const MIN = 60000;

// phase: "focus" | "short" | "long" (pomodoro breaks) | "break" (a manual break in the free timer)
export function begin(bookId, { pomodoro = false, cfg = DEFAULTS } = {}, now = Date.now()) {
    return {
        bookId, pomodoro, cfg, phase: "focus", running: true, since: now,
        left: pomodoro ? cfg.focus * MIN : null, // time left in this phase; null when counting up
        reading: 0, rest: 0, cycles: 0, flips: 0,
    };
}

// Move the clock forward to `now`. A pomodoro phase that ended in the meantime is closed at the
// exact moment it ended and the next one begins there, however long ago that was.
export function tick(state, now = Date.now()) {
    let s = state;
    for (let guard = 0; guard < 500; guard++) {
        if (!s.running) return { ...s, since: now };
        const spent = Math.max(0, now - s.since);
        if (s.left === null || spent < s.left) return spend(s, spent, now);
        const ended = spend(s, s.left, s.since + s.left);
        s = nextPhase(ended);
    }
    return spend(s, Math.max(0, now - s.since), now);
}

function spend(s, ms, at) {
    return {
        ...s, since: at,
        reading: s.reading + (s.phase === "focus" ? ms : 0),
        rest: s.rest + (s.phase === "focus" ? 0 : ms),
        left: s.left === null ? null : s.left - ms,
    };
}

function nextPhase(s) {
    const { cfg } = s;
    if (s.phase === "focus") {
        const cycles = s.cycles + 1;
        const phase = cycles % cfg.every === 0 ? "long" : "short";
        return { ...s, cycles, phase, left: cfg[phase] * MIN, flips: s.flips + 1 };
    }
    return { ...s, phase: "focus", left: cfg.focus * MIN, flips: s.flips + 1 };
}

export const pause = (s, now = Date.now()) => ({ ...tick(s, now), running: false });
export const resume = (s, now = Date.now()) => (s.running ? s : { ...s, running: true, since: now });

// Free timer: step away from reading for a while, then come back with `back`.
export const takeBreak = (s, now = Date.now()) => ({ ...tick(s, now), running: true, phase: "break", left: null });
export const back = (s, now = Date.now()) => ({ ...tick(s, now), running: true, phase: "focus", left: s.pomodoro ? s.cfg.focus * MIN : null });

// Pomodoro: end the current phase early and go on to the next.
export const skip = (s, now = Date.now()) => {
    const t = tick(s, now);
    return { ...nextPhase(t), running: true, since: now };
};

// What to show at `now`, in whole seconds.
export function read(state, now = Date.now()) {
    const s = tick(state, now);
    return {
        state: s,
        reading: Math.floor(s.reading / 1000),
        rest: Math.floor(s.rest / 1000),
        left: s.left === null ? null : Math.max(0, Math.ceil(s.left / 1000)),
        phaseLength: s.pomodoro ? s.cfg[s.phase] * 60 : null,
    };
}

// Sessions saved before pausing existed held only a start time.
export function upgrade(saved) {
    if (!saved) return null;
    if (saved.phase) return saved;
    if (saved.start) return { ...begin(saved.bookId, {}, saved.start) };
    return null;
}
