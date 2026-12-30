// Runs before anything else in a page, so that no script there can keep a key or a move of
// the mouse from CTRL. The rest of it waits until the page is there (content.ts).
import { handName } from "./protocol";
import { Hand } from "./robots";

const scope = globalThis as unknown as Record<string, Hand>;
if (!Object.hasOwn(scope, handName())) scope[handName()] = new Hand();
