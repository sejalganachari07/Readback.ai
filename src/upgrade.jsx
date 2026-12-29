import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";

// Which books a reader may use for "ask" or "listen". Books already in use keep their place;
// free places go to the rest in order. On Premium every book is open.
export function allowedFor(kind, docs, account) {
    const max = account?.limits?.[kind];
    if (max === null || max === undefined) return new Set(docs.map((d) => d.id));
    const col = kind === "ask" ? "askUsed" : "listenUsed";
    const open = new Set(docs.filter((d) => d[col]).map((d) => d.id));
    for (const d of docs) if (open.size < max && !open.has(d.id)) open.add(d.id);
    return open;
}

// "2 of 5 used" with a bar. A limit of null means the plan has none.
export function Meter({ label, used, max, note }) {
    const full = max !== null && used >= max;
    return (
        <div className={`meter${full ? " full" : ""}`}>
            <span><b>{label}</b> <em>{max === null ? `${used} used, unlimited` : `${used} of ${max} used`}</em></span>
            <progress value={max === null ? 0 : Math.min(used, max)} max={max ?? 1} aria-label={`${label}: ${used}${max === null ? "" : ` of ${max}`}`} />
            {note && <small>{note}</small>}
        </div>
    );
}

// The prompt shown when a free limit is reached, or an exclusive item is tried.
export function UpgradeDialog({ message, onClose }) {
    const ref = useRef(null);
    const navigate = useNavigate();
    useEffect(() => { ref.current?.showModal(); }, []);
    const go = (to) => { ref.current.close(); navigate(to); };
    return (
        <dialog ref={ref} className="modal upgrade" onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()} aria-label="Upgrade">
            <div className="modal-body">
                <h2>A little more room?</h2>
                <p>{message}</p>
                <p><small>Premium lifts every limit. You can also earn Premium days with coins in Rewards.</small></p>
                <div className="row">
                    <button onClick={() => go("/pricing")}>See Premium plans</button>
                    <button className="ghost" onClick={() => go("/rewards")}>Open Rewards</button>
                    <button className="ghost" onClick={() => ref.current.close()}>Not now</button>
                </div>
            </div>
        </dialog>
    );
}
