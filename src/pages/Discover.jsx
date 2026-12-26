import { useState } from "react";
import { useStore } from "../store.jsx";
import { BookSearch, Cover, Shelf } from "../ui.jsx";

export default function Discover() {
    const { books, discover, addBook } = useStore();
    const [genre, setGenre] = useState("All");
    const genres = ["All", ...new Set(discover.flatMap((s) => s.books.map((b) => b.genre)))];
    const sections = discover
        .map((s) => ({ ...s, books: s.books.filter((b) => genre === "All" || b.genre === genre) }))
        .filter((s) => s.books.length);

    return (
        <>
            <h1>Explore your next book</h1>
            <p className="lede">Browse by genre, then keep the ones you like.</p>
            <BookSearch />
            <div className="chips" role="group" aria-label="Popular genres">
                {genres.map((g) => <button key={g} className={genre === g ? "" : "ghost"} aria-pressed={genre === g} onClick={() => setGenre(g)}>{g}</button>)}
            </div>
            {sections.map((s) => (
                <Shelf key={s.name} title={s.name}>
                    {s.books.map((item) => {
                        const owned = books.some((b) => b.title.toLowerCase() === item.title.toLowerCase());
                        return (
                            <div className="pick" key={item.title}>
                                <Cover book={item} />
                                <button className="gold" disabled={owned} onClick={() => addBook(item)}>{owned ? "On your shelf" : "Want to read"}</button>
                            </div>
                        );
                    })}
                </Shelf>
            ))}
        </>
    );
}
