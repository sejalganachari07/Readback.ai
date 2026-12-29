// Small request-checking helpers shared by the route files.
export class HttpError extends Error {
    constructor(status, message, code) { super(message); this.status = status; if (code) this.code = code; }
}
export const check = (ok, message, status = 400, code) => { if (!ok) throw new HttpError(status, message, code); };
export const text = (v, name, max = 200) => {
    check(typeof v === "string" && v.trim() && v.trim().length <= max, `${name} must be 1 to ${max} characters`);
    return v.trim();
};
export const optional = (v, name, max) => {
    check(typeof v === "string" && v.trim().length <= max, `${name} must be at most ${max} characters`);
    return v.trim();
};
// The browser sends its own calendar day, so a server in another time zone can't shift streaks.
export const day = (v) => {
    check(typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)), "date must be YYYY-MM-DD");
    return v;
};
export const int =(v, name, min, max) => {
    check(Number.isInteger(v) && v >= min && v <= max, `${name} must be a whole number from ${min} to ${max}`);
    return v;
};
