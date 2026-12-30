// The program's own end of the pipe. It connects when an AI first needs CTRL, and
// again when the browser or CTRL was restarted meanwhile.
import { connect, type Socket } from "node:net";
import { WIRE, type Answer, type Why } from "../core/wire";
import { fits, listen, prove, random, readPlace, same, say } from "./pipe";

const no = (say: string, why?: Why): Answer => ({ ok: false, say, why });
const AWAY = no("CTRL cannot be reached. Tell the person to open the browser that has CTRL, and to turn on \"Let them ask CTRL\" there, in Settings under \"AIs on this computer\".", "away");
const OLD = no("CTRL was updated since this program started. Tell the person to restart this AI session.", "old");
const ENDED = no("The connection to CTRL ended before there was an answer. The browser may have closed. Try again.");

export interface Self {
  name: string;
  folder: string;
}
export interface Call {
  tool: string;
  args: unknown;
  wait: number; // how long the person has to answer
  signal?: AbortSignal;
}

export class Line {
  private socket: Promise<Socket> | undefined;
  private last = 0;
  private readonly waiting = new Map<number, (answer: Answer) => void>();

  constructor(private readonly home: string) {}

  async call(self: Self, { tool, args, wait, signal }: Call): Promise<Answer> {
    if (!fits({ tool, args })) return no("This is too long for CTRL. Say it shorter, or put it into a file.");
    let socket: Socket;
    try {
      socket = await (this.socket ??= this.open(self));
    } catch (answer) {
      this.socket = undefined;
      return answer as Answer;
    }
    const id = ++this.last;
    return new Promise((done) => {
      const finish = (answer: Answer) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", stop);
        this.waiting.delete(id);
        done(answer);
      };
      const stop = () => {
        say(socket, { cancel: id });
        finish(no("Stopped."));
      };
      const timer = setTimeout(finish, wait + 15_000, no("CTRL does not answer. Try again."));
      this.waiting.set(id, finish);
      signal?.addEventListener("abort", stop);
      if (signal?.aborted) stop();
      else say(socket, { id, tool, args, wait });
    });
  }

  end = () => void this.socket?.then((socket) => socket.destroy(), () => undefined);

  // Without a connection it fails with the answer to give instead.
  private open({ name, folder }: Self): Promise<Socket> {
    const place = readPlace(this.home);
    if (!place) return Promise.reject(AWAY);
    if (place.wire !== WIRE) return Promise.reject(OLD);
    return new Promise((done, fail) => {
      const socket = connect(place.pipe);
      const mine = random(16);
      let known = false;
      const hurry = setTimeout(() => socket.destroy(), 5_000);
      socket.unref(); // the AI's own pipe decides how long this program lives
      socket.on("error", () => undefined); // it closes next
      socket.on("connect", () => say(socket, { nonce: mine }));
      socket.on("close", () => {
        clearTimeout(hurry);
        this.socket = undefined;
        if (!known) return fail(AWAY);
        for (const finish of [...this.waiting.values()]) finish(ENDED);
      });
      listen(socket, ({ nonce, proof, id, ...answer }) => {
        if (known) return this.waiting.get(id as number)?.(answer as Answer);
        // Somebody else could have taken the name of the pipe.
        if (typeof nonce !== "string" || !same(proof, prove(place.key, "host", mine, nonce))) return socket.destroy();
        known = true;
        clearTimeout(hurry);
        say(socket, { proof: prove(place.key, "agent", mine, nonce), name, folder });
        done(socket);
      });
    });
  }
}
