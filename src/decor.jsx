import { useLocation } from "react-router-dom";

// Vintage keepsakes that sit in the margins behind the page. They are cut from the
// sticker sheets in public/vintage and never take clicks or screen-reader attention.
// Each piece: file, width in px, rotation, and where it is pinned.
const base = import.meta.env.BASE_URL;

const SETS = {
    "/": [
        ["ship", 300, -4, { right: -30, bottom: 10 }],
        ["compass", 130, -14, { left: 6, top: 96 }],
        ["envelope", 150, 9, { left: 10, bottom: 40 }],
    ],
    "/library": [
        ["typewriter", 210, 3, { right: -10, bottom: 12 }],
        ["seal", 90, -10, { left: 14, bottom: 60 }],
        ["ticket", 150, -8, { right: 20, top: 90 }],
    ],
    "/ask": [
        ["hourglass", 170, 8, { left: 4, top: 110 }],
        ["oval", 130, 7, { right: 10, bottom: 20 }],
    ],
    "/progress": [
        ["clock", 150, 6, { right: 8, top: 92 }],
        ["compass", 120, 14, { left: 8, bottom: 40 }],
        ["seal", 80, 12, { right: 24, bottom: 36 }],
    ],
    "/ai-reader": [
        ["camera", 190, -6, { right: 0, bottom: 24 }],
        ["fan", 150, -8, { left: 0, top: 100 }],
        ["frame", 130, 6, { left: 14, bottom: 30 }],
    ],
    "/discover": [
        ["ship", 280, 3, { right: -20, bottom: 10 }],
        ["ticket", 150, -6, { left: 10, top: 100 }],
    ],
};
const FALLBACK = SETS["/"];

export default function Decor() {
    const { pathname } = useLocation();
    const set = SETS[pathname] ?? FALLBACK;
    return (
        <div className="decor" aria-hidden="true">
            {set.map(([name, width, turn, at]) => (
                <img key={`${pathname}-${name}`} src={`${base}vintage/${name}.webp`} alt="" draggable="false" decoding="async"
                    style={{ ...at, "--w": `${width}px`, "--turn": `${turn}deg` }} />
            ))}
        </div>
    );
}
