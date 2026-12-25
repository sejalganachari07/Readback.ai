// Sample content. Edit this file to change the Discover shelves.
const book = (title, author, pages, color, genre) => ({ title, author, pages, color, genre });

const persuasion = book("Persuasion", "Jane Austen", 250, "#5E6B3B", "Classics");
const villette = book("Villette", "Charlotte Brontë", 570, "#7A2632", "Classics");
const women = book("Little Women", "Louisa May Alcott", 450, "#8A5A36", "Classics");
const franken = book("Frankenstein", "Mary Shelley", 280, "#3F3A52", "Gothic");
const moonstone = book("The Moonstone", "Wilkie Collins", 500, "#6B4226", "Mystery");
const hound = book("The Hound of the Baskervilles", "Arthur Conan Doyle", 260, "#2F4A45", "Mystery");
const udolpho = book("The Mysteries of Udolpho", "Ann Radcliffe", 650, "#46302B", "Gothic");
const carmilla = book("Carmilla", "Sheridan Le Fanu", 110, "#5B1F2B", "Gothic");
const treasure = book("Treasure Island", "Robert Louis Stevenson", 290, "#1F4650", "Adventure");
const monte = book("The Count of Monte Cristo", "Alexandre Dumas", 1240, "#2E3A59", "Adventure");
const north = book("North and South", "Elizabeth Gaskell", 520, "#4F5D4A", "Classics");
const garden = book("The Secret Garden", "Frances Hodgson Burnett", 330, "#4E6330", "Children's");

export const discover = [
    { name: "Recommended for you", books: [persuasion, villette, north, garden] },
    { name: "Trending this season", books: [carmilla, monte, franken, persuasion] },
    { name: "Community favorites", books: [women, franken, north, treasure] },
    { name: "New on our shelves", books: [udolpho, carmilla, monte, treasure] },
    { name: "Mystery", books: [moonstone, hound, udolpho] },
    { name: "Adventure", books: [treasure, monte] },
];
