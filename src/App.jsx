import { NavLink, Route, Routes } from "react-router-dom";
import { useStore } from "./store.jsx";
import { Icon } from "./ui.jsx";
import Home from "./pages/Home.jsx";
import Library from "./pages/Library.jsx";
import Discover from "./pages/Discover.jsx";
import Progress from "./pages/Progress.jsx";
import AiReader from "./pages/AiReader.jsx";

const links = [["/", "Home", "home"], ["/library", "Library", "library"], ["/discover", "Discover", "discover"], ["/progress", "Progress", "progress"], ["/ai-reader", "AI Reader", "reader"]];

export default function App() {
    const { user, signOut } = useStore();
    return (
        <>
            <nav className="top">
                <strong>READBACK AI</strong>
                <div>{links.map(([to, label, icon]) => <NavLink key={to} to={to} end><Icon name={icon} />{label}</NavLink>)}</div>
                <button className="signout" onClick={signOut} title={`Signed in as ${user}`}>Sign out</button>
            </nav>
            <main>
                <Routes>
                    <Route path="/" element={<Home />} />
                    <Route path="/library" element={<Library />} />
                    <Route path="/discover" element={<Discover />} />
                    <Route path="/progress" element={<Progress />} />
                    <Route path="/ai-reader" element={<AiReader />} />
                </Routes>
            </main>
        </>
    );
}
