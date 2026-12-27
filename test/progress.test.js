import { test } from "node:test";
import assert from "node:assert/strict";
import { activityOf, axis, bestStreak, dayKey, duration, listened, monthGoal, period, streak, summary, weekDots } from "../src/progress.js";

const wed = new Date(2026, 11, 23); // Wednesday 23 December 2026

test("dayKey writes local calendar days", () => {
    assert.equal(dayKey(new Date(2026, 0, 5)), "2026-01-05");
});

test("any reading, listening or pages read counts as activity", () => {
    const a = activityOf({ log: { "2026-12-01": 10, "2026-12-02": 0 }, listenLog: { "2026-12-02": 90 }, pagesLog: { "2026-12-03": 4 } });
    assert.deepEqual(Object.keys(a).sort(), ["2026-12-01", "2026-12-02", "2026-12-03"]);
});

test("streaks follow daily activity and survive a quiet today", () => {
    const run = { "2026-12-20": 1, "2026-12-21": 1, "2026-12-22": 1 };
    assert.equal(streak(run, wed), 3);                              // today (the 23rd) can still be saved
    assert.equal(streak({ ...run, "2026-12-23": 1 }, wed), 4);      // and counts once it has activity
    assert.equal(streak({ "2026-12-20": 1 }, wed), 0);              // two quiet days in a row break it
    assert.equal(streak({}, wed), 0);
    // A day with only listening keeps the streak alive.
    const mixed = activityOf({ log: { "2026-12-21": 20 }, listenLog: { "2026-12-22": 300 }, pagesLog: {} });
    assert.equal(streak(mixed, wed), 2);
});

test("best streak finds the longest run", () => {
    assert.equal(bestStreak({ "2026-12-01": 1, "2026-12-02": 1, "2026-12-03": 1, "2026-12-10": 1, "2026-12-11": 1 }), 3);
    assert.equal(bestStreak({}), 0);
});

test("the streak week runs Sunday to Saturday", () => {
    const dots = weekDots({ "2026-12-21": 5, "2026-12-23": 5 }, wed);
    assert.equal(dots.map((d) => d.label).join(""), "SMTWTFS");
    assert.deepEqual(dots.map((d) => d.key), ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"]);
    assert.deepEqual(dots.map((d) => d.active), [false, true, false, true, false, false, false]);
    assert.deepEqual([dots[3].today, dots[4].future, dots[2].future], [true, true, false]);
});

const data = {
    goal: 30,
    log: {
        "2026-12-02": 40, "2026-12-10": 20, "2026-12-22": 50, "2026-12-23": 30,   // this month
        "2026-11-05": 60, "2026-11-20": 30, "2026-11-28": 100,                    // last month: only the 1st to the 23rd compares
        "2025-12-05": 200,
    },
    listenLog: { "2026-12-22": 600, "2026-12-23": 30, "2026-11-10": 300 },
    pagesLog: { "2026-12-02": 25, "2026-12-22": 40, "2026-12-23": 10 },
    books: [
        { status: "done", finishedOn: "2026-12-22" },
        { status: "done", finishedOn: "2026-11-30" },
        { status: "reading", finishedOn: null },
    ],
};

test("this month totals reading and listening separately", () => {
    const s = summary(data, "month", wed);
    assert.deepEqual([s.minutes, s.listenSeconds, s.listenMinutes, s.pages], [140, 630, 11, 75]);
    assert.deepEqual([s.readDays, s.goalDays, s.average, s.booksRead], [4, 3, 35, 1]);
    // Last month's 1st to 23rd had 90 minutes (the 28th is later than that), so 140 is up 56%.
    assert.equal(s.readingChange, 56);
    assert.equal(s.listeningChange, 110); // 630 against 300 seconds
    assert.equal(s.bars.length, 31);
    assert.deepEqual([s.bars[1].minutes, s.bars[21].minutes, s.bars[21].pages, s.bars[21].listen], [40, 50, 40, 10]);
});

test("the last 7 days chart has one bar per day and ignores older days", () => {
    const s = summary(data, "week", wed);
    assert.deepEqual(s.bars.map((b) => b.label), ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"]);
    assert.deepEqual(s.bars.map((b) => b.minutes), [0, 0, 0, 0, 0, 50, 30]);
    assert.deepEqual([s.minutes, s.pages, s.readDays], [80, 50, 2]);
    assert.equal(s.readingChange, 300); // 80 minutes against 20 in the 7 days before
    assert.equal(summary({ log: { "2026-12-23": 10 } }, "week", wed).readingChange, null); // nothing before, so no percentage
});

test("this year charts twelve months and compares with the same stretch of last year", () => {
    const s = summary(data, "year", wed);
    assert.equal(s.bars.length, 12);
    assert.deepEqual(s.bars.map((b) => b.label).slice(0, 3), ["Jan", "Feb", "Mar"]);
    assert.deepEqual([s.bars[10].minutes, s.bars[11].minutes], [190, 140]);
    assert.equal(s.minutes, 330);
    assert.equal(s.booksRead, 2);
    assert.equal(s.readingChange, 65); // 330 now against 200 on 5 December last year
});

test("switching periods changes the numbers and the bars", () => {
    const [m, w, y] = ["month", "week", "year"].map((p) => summary(data, p, wed));
    assert.deepEqual([m.bars.length, w.bars.length, y.bars.length], [31, 7, 12]);
    assert.equal(new Set([m.minutes, w.minutes, y.minutes]).size, 3);
});

test("the monthly goal tracks this month only", () => {
    assert.deepEqual(monthGoal(data.log, 600, wed), { minutes: 140, goal: 600, percent: 23, left: 460, met: false });
    assert.deepEqual(monthGoal(data.log, 100, wed), { minutes: 140, goal: 100, percent: 100, left: 0, met: true });
});

test("the chart scale rounds up to a tidy top", () => {
    assert.deepEqual(axis(52), { step: 15, top: 60, ticks: [0, 15, 30, 45, 60] });
    assert.deepEqual(axis(0).ticks, [0, 1, 2, 3, 4]);
    assert.equal(axis(2400).top, 2400);
});

test("durations read naturally", () => {
    assert.deepEqual([duration(85), duration(180), duration(245), listened(20), listened(0), listened(150)], ["85 min", "3 h", "4 h 5 min", "<1 min", "0 min", "3 min"]);
});

test("period gives last month's same days when this month is longer", () => {
    const p = period("month", new Date(2026, 2, 31)); // 31 March compares with February, which has 28 days
    assert.equal(dayKey(p.prevTo), "2026-02-28");
});
