// The sheets of an Excel file with their names, as rows of text. An .xlsx is a ZIP of XML.
import { strFromU8, unzipSync } from "fflate";
import { DAY } from "./dates";
import { parseXml, type Node } from "./xml";

const PARTS = /^xl\/(workbook|_rels\/workbook\.xml|sharedStrings|styles|worksheets\/[^/]+)\.(xml|rels)$/;
const MAX = 60_000_000;

const all = (node: Node | null | undefined, name: string): Node[] =>
  (node?.children ?? []).flatMap((child) => (child.name.replace(/^\w+:/, "") === name ? [child] : []));
const deep = (node: Node): string =>
  node.children.map((child) => (/(^|:)t$/.test(child.name) ? child.text : /(^|:)rPh$/.test(child.name) ? "" : deep(child))).join("");
// As many columns as Excel has, and more cells than any list needs. A file can name one that is
// billions further, and all those before it would be there as well.
const [COLUMNS, CELLS] = [16_384, 5_000_000];
const column = (place: string) => [...place.replace(/\d+$/, "")].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1;

// Files of the old Excel, and new ones with a password, are in an older container.
export function refuseOldExcel(data: Uint8Array) {
  if (data[0] === 0xd0 && data[1] === 0xcf) throw new Error("This Excel file is old or has a password. Save it as .xlsx without a password and bring that one.");
}
export const isWorkbook = (names: string[]) => names.some((n) => n.startsWith("xl/worksheets/"));

export function readSheets(data: Uint8Array): { name: string; rows: string[][] }[] {
  const files = unzipSync(data, { filter: (f) => PARTS.test(f.name) && f.originalSize < MAX });
  const part = (path: string) => (files[path] ? parseXml(strFromU8(files[path])) : null);
  const texts = all(part("xl/sharedStrings.xml"), "si").map(deep);
  // Dates are numbers with a date format.
  const styles = part("xl/styles.xml");
  const written = new Map(all(all(styles, "numFmts")[0], "numFmt").map((f) => [f.attributes?.numFmtId, f.attributes?.formatCode ?? ""]));
  const isDate = all(all(styles, "cellXfs")[0], "xf").map((xf) => {
    const id = xf.attributes?.numFmtId ?? "";
    return (+id >= 14 && +id <= 22) || /[dy]/i.test((written.get(id) ?? "").replace(/"[^"]*"|\[[^\]]*\]/g, ""));
  });
  // Days since the end of 1899, or since 1904 in files of old Macs.
  const book = part("xl/workbook.xml");
  const start = /^(1|true)$/.test(all(book, "workbookPr")[0]?.attributes?.date1904 ?? "") ? 24107 : 25569;
  // Excel keeps 15 digits. A longer number is no longer the code it was, and must not
  // look like one.
  const written15 = (value: string) => (/^\d{16,}$/.test(value) ? Number(value).toExponential().replace("e", "E") : value);
  const places = new Map(all(part("xl/_rels/workbook.xml.rels"), "Relationship").map(({ attributes: a }) => [a?.Id, `xl/${a?.Target?.replace(/^(\/xl|\.)?\//, "")}`]));
  const listed = all(all(book, "sheets")[0], "sheet").map(({ attributes: a = {} }) => ({ name: a.name ?? "", path: places.get(Object.entries(a).find(([key]) => /(^|:)id$/.test(key))?.[1]) ?? "" }));
  // A file that does not say how its parts belong together still has its sheets.
  const loose = Object.keys(files).filter((path) => path.startsWith("xl/worksheets/") && !listed.some((s) => s.path === path)).sort((a, b) => parseInt(a.match(/\d+/)?.[0] ?? "0", 10) - parseInt(b.match(/\d+/)?.[0] ?? "0", 10));
  let count = 0;
  const rowsOf = (path: string) =>
    all(all(part(path), "sheetData")[0], "row").map((row) => {
      const cells: string[] = [];
      for (const [i, cell] of all(row, "c").entries()) {
        const { r, t, s } = cell.attributes ?? {};
        const value = all(cell, "v")[0]?.text ?? "";
        if (r && column(r) >= COLUMNS) continue;
        const text = t === "s" ? (texts[+value] ?? "") : t === "inlineStr" ? deep(cell) : !t && isDate[+(s ?? -1)] && +value ? new Date(Math.round((+value - start) * DAY)).toISOString().slice(0, 10) : t ? value : written15(value);
        cells[r ? column(r) : i] = text;
      }
      if ((count += cells.length) > CELLS) throw new Error("This Excel file is too large. Keep only the columns that CTRL needs.");
      return Array.from(cells, (cell) => cell ?? "");
    });
  return [...listed, ...loose.map((path) => ({ name: "", path }))]
    .map(({ name, path }) => ({ name, rows: rowsOf(path) }))
    .filter(({ rows }) => rows.some((row) => row.some((cell) => cell.trim())));
}
