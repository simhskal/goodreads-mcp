import type { StackBook } from "./stack.js";

type Row = [
  title: string,
  author: string,
  date: string,
  pages: number,
  rating: number,
  average: number,
  published?: number,
];

/** An invented reader. No title, author, or rating here is real. */
const ROWS: Row[] = [
  ["The Salt Orchard", "Lena Araujo", "01-09", 312, 4, 4.2],
  ["Bright Particular", "Amy Calder", "01-28", 260, 3, 3.7],
  ["How Rivers Decide", "Tomas Wren", "02-15", 418, 4, 4.1],
  ["Winter Letters", "Mia Fold", "03-02", 220, 5, 4.3],
  ["The Orchard Year", "Lena Araujo", "03-22", 340, 4, 4.1],
  ["A Field Guide to Small Failures", "Priya Desh", "04-11", 288, 5, 3.6],
  ["The Lamplighter’s Account", "E. M. Harrow", "05-06", 376, 4, 3.9, 1874],
  ["Night Ferry", "Jonas Pell", "06-03", 246, 2, 3.8],
  ["Kingdom of Ledgers", "Odile Marchetti", "06-29", 904, 4, 4.4],
  ["A Smaller Sea", "Ishaan Roy", "07-04", 276, 5, 4.4],
  ["Three Tides", "Jonas Pell", "07-11", 198, 3, 3.5],
  ["The Understudy", "Carmen Vale", "07-19", 324, 4, 4.0],
  ["Quiet Machines", "Hal Okoro", "07-27", 352, 4, 4.1],
  ["The Lighthouse Year", "Dora Finch", "08-16", 410, 2, 4.5],
  ["Glass Harbour", "Lena Araujo", "09-30", 368, 5, 4.6],
  ["The Long Room", "Peter Asante", "10-18", 296, 3, 3.9],
  ["Weather for Beginners", "Suki Tanabe", "11-21", 184, 4, 4.0],
  ["Notes From the Hill", "Cormac Neal", "12-20", 198, 4, 4.0],
];

export function demoBooks(year: number): StackBook[] {
  return ROWS.map(
    ([title, author, date, pages, rating, averageRating, published]) => ({
      title,
      author,
      shelf: "read",
      dateRead: `${year}-${date}`,
      pages,
      rating,
      averageRating,
      yearPublished: published ?? year - 2,
    }),
  );
}
