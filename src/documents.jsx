import { createContext, useContext, useState } from "react";
import { api, useStore } from "./store.jsx";

export const OFFLINE = "Can't reach the library server. Check that it's running.";

const Documents = createContext(null);
export const useDocuments = () => useContext(Documents);

// The uploaded PDFs, the chat about them and which ones are ticked.
// The Listening Room (listen, read, summarise) and Ask your Book (chat) both use the same copy.
export function DocumentsProvider({ children }) {
    const { signedOut, showLimit, refreshAccount } = useStore();
    const [docs, setDocs] = useState(null);
    const [messages, setMessages] = useState([]);
    const [selected, setSelected] = useState([]);
    const [loadError, setLoadError] = useState("");

    // The text to show for a failed request. A signed-out session goes back to the sign-in page.
    const problem = (e) => {
        if (e.status === 401) { signedOut(true); return ""; }
        if (e.status === 402) { showLimit(e.message); return ""; } // the plan limit window explains it
        return e instanceof TypeError ? OFFLINE : e.message;
    };

    const value = {
        docs, setDocs, messages, setMessages, selected, setSelected, loadError, problem,
        refreshAccount,
        select: (ids, on) => setSelected((s) => (on ? [...new Set([...s, ...ids])] : s.filter((id) => !ids.includes(id)))),
        // Pages call this when they open, so each one starts from what the server has.
        refresh: () => api("GET", "/documents")
            .then((data) => { setDocs(data.documents); setMessages(data.messages); setLoadError(""); })
            .catch((e) => setLoadError(problem(e))),
        update: (doc, body) => api("PATCH", `/documents/${doc.id}`, body).then((d) => setDocs(d.documents)),
    };
    return <Documents.Provider value={value}>{children}</Documents.Provider>;
}
