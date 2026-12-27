import { NavLink, Route, Routes } from "react-router-dom";
import { useStore } from "./store.jsx";
import { Icon } from "./ui.jsx";
import Home from "./pages/Home.jsx";
import Library from "./pages/Library.jsx";
import Discover from "./pages/Discover.jsx";
import Progress from "./pages/Progress.jsx";
import AiReader from "./pages/AiReader.jsx";
import AskBook from "./pages/AskBook.jsx";
import { DocumentsProvider } from "./documents.jsx";

const links = [["/", "Home", "home"], ["/library", "Library", "library"], ["/ask", "Ask your Book", "chat"], ["/progress", "Progress", "progress"], ["/ai-reader", "AI Reader", "reader"]];

export default function App() {
    const { user, signOut, rewards } = useStore();
    const fresh = rewards.filter((r) => !r.scratched).length; // scratch cards waiting on Progress
    return (
        <DocumentsProvider>
            <nav className="top">
                <strong>READBACK AI</strong>
                <div>
                    {links.map(([to, label, icon]) => (
                        <NavLink key={to} to={to} end>
                            <Icon name={icon} />{label}
                            {to === "/progress" && fresh > 0 && <i className="badge" role="img" aria-label={`${fresh} new scratch ${fresh === 1 ? "card" : "cards"}`}>{fresh}</i>}
                        </NavLink>
                    ))}
                </div>
                <button className="signout" onClick={signOut} title={`Signed in as ${user}`}>Sign out</button>
            </nav>
            <main>
                <Routes>
                    <Route path="/" element={<Home />} />
                    <Route path="/library" element={<Library />} />
                    <Route path="/ask" element={<AskBook />} />
                    {/* Not in the menu any more; Home still links here from "Next on your list". */}
                    <Route path="/discover" element={<Discover />} />
                    <Route path="/progress" element={<Progress />} />
                    <Route path="/ai-reader" element={<AiReader />} />
                </Routes>
            </main>
        </DocumentsProvider>
    );
}
