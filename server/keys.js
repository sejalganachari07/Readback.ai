// More than one Sarvam key can be set, so when one runs out of credit or hits its limit the next takes over.
// SARVAM_API_KEY is the main one. SARVAM_API_KEY_2 (and _3, ...) are backups. A comma list in the first also works.
let preferred = 0; // the key that last worked

export function sarvamKeys(env = process.env) {
    const named = Object.keys(env).filter((k) => /^SARVAM_API_KEY_\d+$/.test(k)).sort((a, b) => Number(a.split("_").pop()) - Number(b.split("_").pop()));
    const raw = [env.SARVAM_API_KEY, ...named.map((k) => env[k])].filter(Boolean).flatMap((v) => v.split(","));
    return [...new Set(raw.map((k) => k.trim()).filter(Boolean))];
}

// Hands out keys one after another for a single request, starting from the one that last worked.
export function keyRing(keys = sarvamKeys()) {
    let tried = 0;
    const index = () => (preferred + tried) % keys.length;
    return {
        count: keys.length,
        get key() { return keys[index()]; },
        // The current key was refused (no credit, rejected, or rate limited). Moves to the next, if there is one.
        next() {
            if (tried + 1 >= keys.length) return false;
            tried++;
            return true;
        },
        worked() { preferred = index(); },
    };
}
