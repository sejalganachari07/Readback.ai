import { NavLink } from "react-router-dom";
import { useStore } from "../store.jsx";
import { Meter } from "../upgrade.jsx";
import AskBook from "./AskBook.jsx";
import AiReader from "./AiReader.jsx";

// One home for everything that works on your uploaded documents: asking them questions and listening to them.
// Each tab keeps its own usage count, so questions and listening time are never mixed.
export default function AiHub({ tab }) {
    const { account } = useStore();
    const { limits, usage } = account;
    return (
        <>
            <div className="hub-bar">
                <h1>AI Reader</h1>
                <nav className="hub-tabs" aria-label="AI Reader">
                    <NavLink to="/ask">Ask your Book</NavLink>
                    <NavLink to="/ai-reader">The Listening Room</NavLink>
                </nav>
                {tab === "ask"
                    ? <Meter label="Books in use" used={usage.ask} max={limits.ask} note={`${usage.queriesMonth} questions this month`} />
                    : <Meter label="PDFs in use" used={usage.listen} max={limits.listen} note={`${usage.listenMinutesMonth} minutes listened this month`} />}
            </div>
            {tab === "ask" ? <AskBook /> : <AiReader />}
        </>
    );
}
