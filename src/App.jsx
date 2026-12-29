import { useEffect, useState } from "react";
import { Navigate, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { useStore } from "./store.jsx";
import { Icon } from "./ui.jsx";
import { useTheme } from "./theme.js";
import Welcome, { wantsWelcome } from "./welcome.jsx";
import Home from "./pages/Home.jsx";
import Library from "./pages/Library.jsx";
import Progress from "./pages/Progress.jsx";
import AiHub from "./pages/AiHub.jsx";
import Pricing from "./pages/Pricing.jsx";
import Rewards from "./pages/Rewards.jsx";
import { DocumentsProvider } from "./documents.jsx";
import { SessionProvider } from "./session.jsx";
import { UpgradeDialog } from "./upgrade.jsx";

const links = [["/", "Home", "home"], ["/library", "Library", "library"], ["/ai-reader", "AI Reader", "reader"], ["/progress", "Progress", "progress"], ["/rewards", "Rewards", "gift"]];

// What the reader has put on from Rewards shows up as settings on the page itself, so CSS can restyle it.
function useLooks(equipped) {
    useEffect(() => {
        const root = document.documentElement;
        for (const slot of ["room", "shelf", "cover"]) {
            const effect = equipped?.[slot]?.effect;
            if (effect) root.dataset[slot] = effect; else delete root.dataset[slot];
        }
        return () => { for (const slot of ["room", "shelf", "cover"]) delete root.dataset[slot]; };
    }, [equipped?.room?.effect, equipped?.shelf?.effect, equipped?.cover?.effect]);
}

export default function App() {
    const { user, signOut, rewards, account, game, limit, dismissLimit } = useStore();
    const [theme, toggleTheme] = useTheme();
    const [welcome, setWelcome] = useState(wantsWelcome);
    const { pathname } = useLocation();
    const fresh = rewards.filter((r) => !r.scratched).length; // scratch cards waiting on Progress
    useLooks(game.equipped);
    const worn = game.equipped;
    return (
        <SessionProvider>
        <DocumentsProvider>
            <nav className="top">
                <strong className="brand"><img className="logo" src={`${import.meta.env.BASE_URL}logo.webp`} alt="" />READBACK AI</strong>
                <div>
                    {links.map(([to, label, icon]) => (
                        <NavLink key={to} to={to} end className={({ isActive }) => (isActive || (to === "/ai-reader" && pathname === "/ask") ? "active" : "")}>
                            <Icon name={icon} />{label}
                            {to === "/progress" && fresh > 0 && <i className="badge" role="img" aria-label={`${fresh} new scratch ${fresh === 1 ? "card" : "cards"}`}>{fresh}</i>}
                        </NavLink>
                    ))}
                </div>
                <span className="tools">
                    <NavLink to="/rewards" className="level-chip" title="Your level, XP and coins">
                        Lv {game.level} <small>{game.xp} XP</small> <small>{game.coins} coins</small>
                    </NavLink>
                    <NavLink to="/pricing" className={`plan-chip${account.premium ? " on" : ""}`} title={account.premium ? "You have Premium" : "See Premium plans"}>
                        {account.premium ? "Premium" : "Upgrade"}
                    </NavLink>
                    <button className="theme-toggle" onClick={toggleTheme} aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"} title={theme === "dark" ? "Light theme" : "Dark theme"}>
                        <Icon name={theme === "dark" ? "sun" : "moon"} />
                    </button>
                    <button className="signout" onClick={signOut} title={`Signed in as ${user}`}>
                        {worn.avatar && <span aria-hidden="true">{worn.avatar.effect} </span>}Sign out
                    </button>
                </span>
            </nav>
            {welcome && <Welcome name={user} onDone={() => setWelcome(false)} />}
            <main>
                {worn.badge && <p className="worn-badge" title="Your reading badge">{worn.badge.effect}</p>}
                <Routes>
                    <Route path="/" element={<Home />} />
                    <Route path="/library" element={<Library />} />
                    <Route path="/ask" element={<AiHub tab="ask" />} />
                    <Route path="/ai-reader" element={<AiHub tab="listen" />} />
                    <Route path="/progress" element={<Progress />} />
                    <Route path="/rewards" element={<Rewards />} />
                    <Route path="/pricing" element={<Pricing />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
            </main>
            {limit && <UpgradeDialog message={limit} onClose={dismissLimit} />}
        </DocumentsProvider>
        </SessionProvider>
    );
}
