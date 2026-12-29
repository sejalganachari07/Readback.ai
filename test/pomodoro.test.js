import test from "node:test";
import assert from "node:assert/strict";
import { back, begin, pause, read, resume, skip, takeBreak, tick, upgrade } from "../src/pomodoro.js";

const T0 = 1_000_000_000_000;
const min = (n) => n * 60000;
const cfg = { focus: 25, short: 5, long: 15, every: 4 };

test("free timer counts up from the clock, not from ticks", () => {
    const s = begin(1, {}, T0);
    assert.equal(read(s, T0 + min(90) + 1500).reading, 90 * 60 + 1); // a tab asleep for 90 minutes is still exact
    assert.equal(read(s, T0).left, null);
});

test("pausing stops reading time and resuming carries on", () => {
    let s = begin(1, {}, T0);
    s = pause(s, T0 + min(10));
    assert.equal(read(s, T0 + min(40)).reading, 600);
    s = resume(s, T0 + min(40));
    assert.equal(read(s, T0 + min(45)).reading, 15 * 60);
});

test("a break is kept apart from reading", () => {
    let s = begin(1, {}, T0);
    s = takeBreak(s, T0 + min(20));
    const mid = read(s, T0 + min(25));
    assert.equal(mid.reading, 1200);
    assert.equal(mid.rest, 300);
    s = back(s, T0 + min(25));
    const end = read(s, T0 + min(30));
    assert.equal(end.reading, 1500);
    assert.equal(end.rest, 300);
});

test("pomodoro counts down and moves to a short break, then back to focus", () => {
    const s = begin(1, { pomodoro: true, cfg }, T0);
    assert.equal(read(s, T0).left, 25 * 60);
    assert.equal(read(s, T0 + min(10)).left, 15 * 60);
    const brk = read(s, T0 + min(26));
    assert.equal(brk.state.phase, "short");
    assert.equal(brk.reading, 25 * 60); // only the focus stretch counts
    assert.equal(brk.rest, 60);
    assert.equal(brk.left, 4 * 60);
    const again = read(s, T0 + min(31) + 2000);
    assert.equal(again.state.phase, "focus");
    assert.equal(again.reading, 25 * 60 + 62);
    assert.equal(again.rest, 5 * 60);
});

test("every fourth focus ends with the long break", () => {
    const s = begin(1, { pomodoro: true, cfg }, T0);
    const fourth = read(s, T0 + min((25 + 5) * 3 + 25 + 1));
    assert.equal(fourth.state.phase, "long");
    assert.equal(fourth.state.cycles, 4);
    assert.equal(fourth.reading, 100 * 60);
});

test("closing a tab for hours loses nothing and phases end where they truly ended", () => {
    const s = begin(1, { pomodoro: true, cfg }, T0);
    const r = read(s, T0 + min(25 + 5 + 25 + 5 + 7));
    assert.equal(r.state.phase, "focus");
    assert.equal(r.reading, (25 + 25 + 7) * 60);
    assert.equal(r.rest, 10 * 60);
    assert.equal(r.left, 18 * 60);
});

test("pausing in the middle of a pomodoro holds the countdown", () => {
    let s = begin(1, { pomodoro: true, cfg }, T0);
    s = pause(s, T0 + min(5));
    assert.equal(read(s, T0 + min(500)).left, 20 * 60);
    s = resume(s, T0 + min(500));
    assert.equal(read(s, T0 + min(510)).left, 10 * 60);
});

test("skipping ends the phase early and goes on to the next", () => {
    let s = begin(1, { pomodoro: true, cfg }, T0);
    s = skip(s, T0 + min(20)); // finish focusing early
    assert.equal(read(s, T0 + min(21)).state.phase, "short");
    assert.equal(read(s, T0 + min(21)).reading, 20 * 60);
    s = skip(s, T0 + min(21)); // skip the break
    const r = read(s, T0 + min(22));
    assert.equal(r.state.phase, "focus");
    assert.equal(r.reading, 21 * 60);
    assert.equal(r.rest, 60);
});

test("a session saved by the older timer is picked up", () => {
    const s = upgrade({ bookId: 3, start: T0 });
    assert.equal(read(s, T0 + min(12)).reading, 720);
    assert.equal(upgrade(null), null);
    assert.equal(tick(s, T0).bookId, 3);
});
