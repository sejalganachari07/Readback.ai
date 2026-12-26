// Sample content. Edit this file to change the Discover shelves.
// Cover ids and keys come from https://openlibrary.org.
const book = (title, author, pages, color, genre, work, coverId) => ({ title, author, pages, color, genre, olKey: `/works/${work}`, coverId });

const persuasion = book("Persuasion", "Jane Austen", 250, "#5E6B3B", "Classics", "OL66544W", 12824691);
const villette = book("Villette", "Charlotte Brontë", 570, "#7A2632", "Classics", "OL1095403W", 5737854);
const women = book("Little Women", "Louisa May Alcott", 450, "#8A5A36", "Classics", "OL29983W", 8775559);
const franken = book("Frankenstein", "Mary Shelley", 280, "#3F3A52", "Gothic", "OL450063W", 12356249);
const moonstone = book("The Moonstone", "Wilkie Collins", 500, "#6B4226", "Mystery", "OL176092W", 8237041);
const hound = book("The Hound of the Baskervilles", "Arthur Conan Doyle", 260, "#2F4A45", "Mystery", "OL262454W", 8063264);
const udolpho = book("The Mysteries of Udolpho", "Ann Radcliffe", 650, "#46302B", "Gothic", "OL695211W", 118207);
const carmilla = book("Carmilla", "Sheridan Le Fanu", 110, "#5B1F2B", "Gothic", "OL2895536W", 973851);
const treasure = book("Treasure Island", "Robert Louis Stevenson", 290, "#1F4650", "Adventure", "OL24034W", 13859660);
const monte = book("The Count of Monte Cristo", "Alexandre Dumas", 1240, "#2E3A59", "Adventure", "OL20201553W", 8851690);
const north = book("North and South", "Elizabeth Gaskell", 520, "#4F5D4A", "Classics", "OL1103203W", 8242253);
const garden = book("The Secret Garden", "Frances Hodgson Burnett", 330, "#4E6330", "Children's", "OL69612W", 12622062);

export const discover = [
    { name: "Recommended for you", books: [persuasion, villette, north, garden] },
    { name: "Trending this season", books: [carmilla, monte, franken, persuasion] },
    { name: "Community favorites", books: [women, franken, north, treasure] },
    { name: "New on our shelves", books: [udolpho, carmilla, monte, treasure] },
    { name: "Mystery", books: [moonstone, hound, udolpho] },
    { name: "Adventure", books: [treasure, monte] },
];
