// The entry for CTRL in the settings of another program. All else in that file stays as it is,
// to the last sign: its comments, its order, and what CTRL knows nothing about. A file that is
// not clear is left alone.

export class Unclear extends Error {}

export interface Entry {
  command: string;
  args: string[];
}
// How the settings of a program are written.
export interface Form {
  find(text: string): string | undefined; // the entry as it stands there
  put(text: string, entry: Entry): string; // also in place of an old one
  drop(text: string): string;
}
const NAME = "ctrl";

const endOf = (text: string) => (text.includes("\r\n") ? "\r\n" : "\n");
const lineOf = (text: string, at: number) => text.lastIndexOf("\n", at - 1) + 1;
// Other programs may read a file in which this one finds a mistake, and the other way round.
function clearly<T>(read: () => T): T {
  try {
    return read();
  } catch {
    throw new Unclear();
  }
}

// --- JSON, also with comments and with a comma behind the last one ----------------------------

interface Node {
  start: number;
  end: number;
  inside?: Member[]; // of an object
}
interface Member {
  key: string;
  start: number;
  node: Node;
  comma?: number; // where the one behind it is
}
const SPACE = /(?:\s|\/\/.*|\/\*[^]*?\*\/)*/y;
const STRING = /"(?:[^"\\\n]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*"/y;
const PLAIN = new RegExp(`${STRING.source}|true|false|null|-?\\d[\\d.eE+-]*`, "y");

function read(text: string): Node {
  let at = 0;
  const take = (pattern: RegExp) => {
    pattern.lastIndex = at;
    const [found] = pattern.exec(text) ?? [];
    if (found === undefined) throw new Unclear();
    at += found.length;
    return found;
  };
  const is = (sign: string) => {
    take(SPACE);
    if (text[at] !== sign) return false;
    at++;
    return true;
  };
  const node = (): Node => {
    take(SPACE);
    const start = at;
    const object = text[at] === "{";
    if (!object && text[at] !== "[") {
      take(PLAIN);
      return { start, end: at };
    }
    at++;
    const inside: Member[] = [];
    while (!is(object ? "}" : "]")) {
      const last = inside.at(-1);
      if (last && last.comma === undefined) throw new Unclear();
      const member: Member = { key: "", start: at, node: { start: at, end: at } };
      if (object) member.key = JSON.parse(take(STRING)) as string;
      if (object && !is(":")) throw new Unclear();
      member.node = node();
      if (is(",")) member.comma = at - 1;
      inside.push(member);
    }
    return { start, end: at, ...(object && { inside }) };
  };
  const root = node();
  take(SPACE);
  if (at < text.length) throw new Unclear();
  return root;
}

// `group`: under which name the program keeps its servers.
export function json(group: string): Form {
  const look = (text: string) => {
    const root = clearly(() => read(text));
    const of = (node: Node | undefined, key: string) => {
      const [first, twice] = node?.inside?.filter((one) => one.key === key) ?? [];
      if (twice) throw new Unclear();
      return first;
    };
    const all = of(root, group)?.node;
    if (!root.inside || (all && !all.inside)) throw new Unclear();
    return { root, all, entry: of(all, NAME) };
  };
  return {
    find(text) {
      const { entry } = text.trim() ? look(text) : {};
      return entry && text.slice(entry.node.start, entry.node.end);
    },
    put(text, entry) {
      if (!text.trim()) return `${JSON.stringify({ [group]: { [NAME]: entry } }, null, 2)}\n`;
      const { root, all, entry: old } = look(text);
      const [into, key, value] = all ? [all, NAME, entry] : [root, group, { [NAME]: entry }];
      const end = endOf(text);
      // How far in something stands, when nothing is before it on its line.
      const indent = (at: number) => /^[ \t]*$/.exec(text.slice(lineOf(text, at), at))?.[0];
      const first = root.inside![0];
      const step = (first && indent(first.start)) || "  ";
      const lines = !first || text.trim().includes("\n");
      const write = (what: unknown, far: string | undefined) => (far === undefined ? JSON.stringify(what) : JSON.stringify(what, null, step).replaceAll("\n", end + far));
      if (old) return text.slice(0, old.node.start) + write(value, indent(old.start)) + text.slice(old.node.end);
      const last = into.inside!.at(-1);
      const far = last ? indent(last.start) : lines ? /^[ \t]*/.exec(text.slice(lineOf(text, into.start)))![0] + step : undefined;
      const fresh = `${far === undefined ? "" : end + far}${JSON.stringify(key)}: ${write(value, far)}`;
      if (!last) {
        const inner = text.slice(into.start + 1, into.end - 1).trimEnd();
        return text.slice(0, into.start + 1) + inner + fresh + (far === undefined ? "" : end + far.slice(0, -step.length)) + text.slice(into.end - 1);
      }
      if (far === undefined) return `${text.slice(0, last.node.end)}, ${fresh}${text.slice(last.node.end)}`;
      // What is said about the last one on its line stays there.
      const from = last.comma === undefined ? last.node.end : last.comma + 1;
      const said = /^[ \t]*(?:\/\/.*|\/\*.*?\*\/)?/.exec(text.slice(from))![0];
      const comma = last.comma === undefined ? "," : "";
      return `${text.slice(0, from)}${comma}${said}${fresh}${comma ? "" : ","}${text.slice(from + said.length)}`;
    },
    drop(text) {
      const { all, entry } = text.trim() ? look(text) : {};
      if (!all || !entry) return text;
      const members = all.inside!;
      const before = members[members.indexOf(entry) - 1];
      const rest = text.slice(entry.comma === undefined ? entry.node.end : entry.comma + 1);
      if (entry !== members.at(-1)) return text.slice(0, entry.start) + rest.trimStart();
      if (entry.comma !== undefined && before) return text.slice(0, entry.start).trimEnd() + rest;
      if (before) return text.slice(0, before.comma) + text.slice(before.comma! + 1, entry.start).trimEnd() + rest;
      const head = text.slice(0, entry.start).trimEnd();
      return head + (head.length === all.start + 1 ? rest.trimStart() : rest);
    },
  };
}

// --- TOML, in which a table goes on until the next [name] -------------------------------------

interface Table {
  name: string[];
  start: number;
  end: number; // of the last thing in it that is no comment
}
const TOKEN = /"""(?:\\[^]|[^\\])*?"""|'''[^]*?'''|"(?!"")(?:[^"\\\n]|\\.)*"|'(?!'')[^'\n]*'|#.*|[^]/y;
const HEAD = /\[\[?((?:"(?:[^"\\\n]|\\.)*"|'[^'\n]*'|[^\]"'#\n])+)\]\]?/y;
const words = (name: string) => [...name.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|[^\s."']+/g)].map(([all, a, b]) => a ?? b ?? all);

function tables(text: string): Table[] {
  const found: Table[] = [{ name: [], start: 0, end: 0 }];
  let depth = 0;
  let first = true; // nothing stands before it on its line
  const take = (pattern: RegExp, at: number) => {
    pattern.lastIndex = at;
    const [all, name = ""] = pattern.exec(text) ?? [];
    if (all === undefined || all === '"' || all === "'") throw new Unclear();
    return { all, name };
  };
  for (let at = 0; at < text.length; ) {
    const isHead = first && !depth && text[at] === "[";
    const { all, name } = take(isHead ? HEAD : TOKEN, at);
    if (isHead) found.push({ name: words(name), start: lineOf(text, at), end: at });
    else if (all === "[" || all === "{") depth++;
    else if (all === "]" || all === "}") depth--;
    at += all.length;
    if (all === "\n") first = true;
    else if (all.trim() && !all.startsWith("#")) {
      first = false;
      found.at(-1)!.end = at;
    }
  }
  if (depth) throw new Unclear();
  return found;
}

const GROUP = "mcp_servers";
export const toml: Form = {
  find(text) {
    const all = tables(text);
    // It can also stand there in one of the other ways that TOML has for the same.
    for (const { name, start, end } of all) {
      const other = !name.length ? /^[ \t]*["']?mcp_servers["']?[ \t]*[.=]/m : name.length === 1 && name[0] === GROUP ? /^[ \t]*["']?ctrl["']?[ \t]*[.=]/m : undefined;
      if (other?.test(text.slice(start, end))) throw new Unclear();
    }
    const own = all.filter(isOurs);
    const [main, twice] = own.filter(({ name }) => name.length === 2);
    if (twice || (!main && own.length)) throw new Unclear();
    return main && text.slice(main.start, main.end);
  },
  put(text, { command, args }) {
    const rest = toml.find(text) === undefined ? text : toml.drop(text);
    const end = endOf(text);
    const block = [`[${GROUP}.${NAME}]`, `command = ${JSON.stringify(command)}`, `args = ${JSON.stringify(args)}`, ""].join(end);
    return `${rest}${rest && !rest.endsWith("\n") ? end : ""}${rest.trim() ? end : ""}${block}`;
  },
  drop(text) {
    return tables(text)
      .filter(isOurs)
      .reverse()
      .reduce((left, { start, end }) => {
        const head = left.slice(0, start).replace(/(\n)\r?\n$/, "$1");
        const rest = left.slice(end).replace(/^[ \t]*(?:#.*)?(?:\r?\n)?/, "");
        return head + (head ? rest : rest.trimStart());
      }, text);
  },
};
const isOurs = ({ name }: Table) => name[0] === GROUP && name[1] === NAME;
