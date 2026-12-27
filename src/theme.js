import { useEffect, useState } from "react";

const KEY = "readback.theme";

// Saved choice first, otherwise follow the system setting.
export function initialTheme() {
    try {
        const saved = localStorage.getItem(KEY);
        if (saved === "dark" || saved === "light") return saved;
    } catch { /* storage blocked */ }
    return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
}

export function useTheme() {
    const [theme, setTheme] = useState(initialTheme);
    useEffect(() => {
        applyTheme(theme);
        try { localStorage.setItem(KEY, theme); } catch { /* storage blocked */ }
    }, [theme]);
    return [theme, () => setTheme((t) => (t === "dark" ? "light" : "dark"))];
}
