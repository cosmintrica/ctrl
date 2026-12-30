// Just enough XML for KeePass and Excel: elements, attributes, text and CDATA. Entities other
// than the five standard ones and numbers are left as written, so a file cannot
// expand into something larger than itself.
export interface Node {
  name: string;
  text: string;
  children: Node[];
  attributes?: Record<string, string>;
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (v: string) =>
  v.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (whole, hex?: string, number?: string, name?: string) => {
    if (name) return NAMED[name.toLowerCase()]!;
    const code = hex ? parseInt(hex, 16) : Number(number);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

export function parseXml(input: string): Node | null {
  const top: Node = { name: "", text: "", children: [] };
  const open = [top];
  // What has no end goes on to the end of the file, or each beginning would look for it again.
  const token = /<!--[\s\S]*?(?:-->|$)|<\?[\s\S]*?(?:\?>|$)|<!\[CDATA\[([\s\S]*?)(?:\]\]>|$)|<!DOCTYPE[^>]*(?:>|$)|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (const [, cdata, end, start, said, closed, text] of input.matchAll(token)) {
    const here = open.at(-1)!;
    if (cdata !== undefined) here.text += cdata;
    else if (text !== undefined) here.text += decode(text);
    else if (end !== undefined) {
      if (open.length === 1 || here.name !== end) return null; // not well formed
      open.pop();
    } else if (start !== undefined) {
      const node: Node = { name: start, text: "", children: [] };
      if (said) node.attributes = Object.fromEntries([...said.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => [m[1]!, decode(m[2] ?? m[3] ?? "")]));
      here.children.push(node);
      if (!closed) open.push(node);
    }
  }
  return open.length === 1 ? (top.children[0] ?? null) : null;
}
