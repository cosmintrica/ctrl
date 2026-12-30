// Puts files into a ZIP. The same files give the same ZIP to the last byte, whenever and wherever
// it is made, so that anybody can make it again and compare the two.
import { zipSync } from "fflate";

// A ZIP keeps a time for each file. The real one would only say when somebody built it. This is
// the first that a ZIP can hold, by the clock on the wall, so no time zone changes it.
const mtime = new Date(1980, 0, 1);

// `files`: what is in each file, by its path.
export const makeZip = (files) => zipSync(Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))), { level: 9, mtime });
