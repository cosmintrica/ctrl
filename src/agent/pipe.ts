// The way from the program of an AI to the one that the browser started: a named pipe,
// with a name and a key that are new each time. Each side shows that it knows the key
// and neither sends it, so whoever sits on an old name learns nothing.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Socket } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";

declare const __E2E__: boolean;
export const TESTED = typeof __E2E__ === "boolean" && __E2E__;
export const HOME = (TESTED && process.env.CTRL_HOME) || join(homedir(), ".ctrl");
export const file = (home: string) => join(home, "bridge.json");

// Where the browser's program listens. Only this Windows user can read it.
export interface Place {
  wire: number;
  pipe: string;
  key: string;
  since: number; // when the person let programs in, in that browser
  browser: string;
  shows?: boolean; // they may ask to see a password or a key itself
}
export function readPlace(home: string): Place | undefined {
  try {
    const place = JSON.parse(readFileSync(file(home), "utf8")) as Place;
    return typeof place.pipe === "string" && typeof place.key === "string" ? place : undefined;
  } catch {
    return undefined; // no browser has it now
  }
}

export const random = (bytes: number) => randomBytes(bytes).toString("hex");
// `side` keeps one side's proof from being good for the other.
export const prove = (key: string, side: "host" | "agent", first: string, second: string) =>
  createHmac("sha256", Buffer.from(key, "hex")).update(JSON.stringify([side, first, second])).digest("hex");
export function same(given: unknown, right: string): boolean {
  const [a, b] = [Buffer.from(String(given)), Buffer.from(right)];
  return a.length === b.length && timingSafeEqual(a, b);
}

// One message on each line. Whoever sends more than fits, or something else, is cut off.
const MOST = 100_000;
export type Message = Record<string, unknown>;
export const fits = (message: object) => JSON.stringify(message).length < MOST - 100; // with its number and time
export const say = (socket: Socket, message: object) => {
  if (socket.writableLength > 10 * MOST) socket.destroy(); // it does not read
  else socket.write(`${JSON.stringify(message)}\n`);
};
export function listen(socket: Socket, hear: (message: Message) => void) {
  let rest = "";
  socket.setEncoding("utf8");
  socket.on("data", (text: string) => {
    const lines = (rest + text).split("\n");
    rest = lines.pop()!;
    if ([rest, ...lines].some((line) => line.length > MOST)) return void socket.destroy();
    for (const line of lines) {
      if (socket.destroyed) return;
      try {
        const message: unknown = JSON.parse(line);
        if (!message || typeof message !== "object") throw new Error("Not a message.");
        hear(message as Message);
      } catch {
        socket.destroy();
      }
    }
  });
}
