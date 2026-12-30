// Passkeys with the PRF extension. Each answers the same question with the same secret, and
// that secret opens the vault. Windows Hello, Touch ID and Face ID hold one for this device.
// A phone or a security key holds one for the day the master password is forgotten.
import { concat, fromBase64, random, toBase64, toHex, utf8 } from "../core/bytes";
import type { Api, Proof, SpareAnswer, Spares } from "../core/engine";

export const canUseDevice = async () =>
  typeof PublicKeyCredential === "function" &&
  (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false));

export const onMac = () => /^Mac/.test(navigator.platform);
export const deviceName = (extension: boolean) => (!extension ? "your face or finger" : onMac() ? "Touch ID" : "Windows Hello");

const secretsOf = (credential: Credential | null): string[] => {
  const { first, second } = (credential as PublicKeyCredential | null)?.getClientExtensionResults().prf?.results ?? {};
  return [first, second].flatMap((one) => (one ? [toBase64(new Uint8Array(one as ArrayBuffer))] : []));
};
const idOf = (credential: PublicKeyCredential) => toBase64(new Uint8Array(credential.rawId));

// The question of the browser would stay on the screen for minutes, also after CTRL has locked
// or somebody pressed Cancel. A yes to it would then still count. Whoever asks takes a signal
// before anything else, because Cancel can also come while CTRL gets ready to ask.
let asking: AbortController | undefined;
const signal = () => (asking = new AbortController()).signal;
export const stopAsking = () => asking?.abort();

// The browser says the same for no, for too late, and for a phone that it cannot reach.
const refused = (then: string) => (error: Error) => {
  if (error.name === "NotAllowedError") throw new Error(`That was not confirmed. ${then}.`);
  if (error.name === "InvalidStateError") throw new Error("That phone keeps a key to this vault already.");
  if (error.name === "SecurityError") throw new Error("The browser did not let CTRL ask. In its settings for extensions, allow CTRL on all sites.");
  throw error;
};

type Hints = { hints: ("client-device" | "hybrid")[] }; // TypeScript does not know them yet
async function make(signal: AbortSignal, where: AuthenticatorAttachment, name: string, questions: AuthenticationExtensionsPRFValues, more: Partial<PublicKeyCredentialCreationOptions> & Hints) {
  signal.throwIfAborted();
  const made = (await navigator.credentials.create({
    signal,
    publicKey: {
      challenge: random(32),
      rp: { name: "CTRL" },
      user: { id: random(16), name, displayName: name },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: where, userVerification: "required", residentKey: "preferred" },
      extensions: { prf: { eval: questions } },
      ...more,
    },
  })) as PublicKeyCredential | null;
  if (!made) throw new Error("Nothing was set up.");
  return made;
}

// --- This device ------------------------------------------------------------------

// Whether the system asks for a face, a finger or the PIN right now. It does that in a window of its
// own, which can be anywhere, so the screen says what it waits for.
const listening = new Set<() => void>();
let open = 0;
const count = (more: number) => ((open += more), listening.forEach((tell) => tell()));
export const waiting = { now: () => open > 0, hear: (tell: () => void) => (listening.add(tell), () => void listening.delete(tell)) };
async function shown<T>(question: Promise<T>): Promise<T> {
  count(1);
  try {
    return await question;
  } finally {
    count(-1);
  }
}

async function ask(signal: AbortSignal, id: string, salt: string) {
  signal.throwIfAborted();
  return shown(navigator.credentials
    .get({
      signal,
      publicKey: {
        challenge: random(32),
        allowCredentials: [{ type: "public-key", id: fromBase64(id), transports: ["internal"] }],
        userVerification: "required",
        extensions: { prf: { eval: { first: fromBase64(salt) } } },
      },
    }))
    .catch(refused("Try again, or use the master password"));
}

export async function setUpDevice(engine: Api, extension: boolean, proof: Proof) {
  const still = signal();
  await engine.prove(proof); // a wrong password is said before the system asks for a face
  const salt = random(32);
  const made = await shown(make(still, "platform", "CTRL vault", { first: salt }, { hints: ["client-device"] })).catch(refused("Try again, or keep using the master password"));
  const [before] = secretsOf(made);
  // Asked again at once, because the browser's own password manager can make a key that opens
  // nothing later. Safari wants a new tap for every question, so there one answer is enough.
  const again = extension || !before ? await ask(still, idOf(made), toBase64(salt)).catch((error: Error) => {
    throw keeperOf(made) === BROWSER ? new Error(`The browser kept that key in its own password manager, which cannot open a vault yet. Try again and choose ${deviceName(extension)}.`) : error;
  }) : made;
  const [secret] = secretsOf(again);
  if (!secret || (before && before !== secret))
    throw new Error("This device cannot protect the vault that way yet. Update the system and the browser, or keep using the master password.");
  await engine.enableDevice(idOf(made), toBase64(salt), secret, proof);
}

// What this device keeps for the vault. The system wants a face, a finger or the
// PIN first, every time.
export async function deviceSecret(engine: Api): Promise<string> {
  const still = signal();
  const challenge = await engine.deviceChallenge();
  if (!challenge) throw new Error("Device unlock is not set up here.");
  const [secret] = secretsOf(await ask(still, challenge.id, challenge.salt));
  if (!secret) throw new Error("The device did not return its key. Use the master password.");
  return secret;
}

export const openWithDevice = async (engine: Api) => engine.unlockWithDevice(await deviceSecret(engine));

// --- A phone ------------------------------------------------------------------------

// A passkey belongs to a domain. Nobody can ever own one that ends in .alt (RFC 9476), so no
// website can ask a phone for this key. CTRL can, because it may read every website.
const DOMAIN = "ctrl.alt";
const PATIENCE = 5 * 60_000; // until somebody has found the phone

// Some password managers hash the question once more when it comes over a QR code, and one day
// they may stop. So each is asked in both forms, and one of the two answers always fits.
const bothForms = async (salt: string): Promise<AuthenticationExtensionsPRFValues> => {
  const first = fromBase64(salt);
  return { first, second: await crypto.subtle.digest("SHA-256", concat(utf8("WebAuthn PRF\0"), first)) };
};

// The same for one vault, so that a key which was made and never tried is replaced on the
// phone. Windows writes this into a log, so nothing can be learned from it.
const userOf = async (salt: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", concat(utf8("user"), fromBase64(salt)))).slice(0, 16);

// False when the phone cannot show that it is near. Unknown counts as yes.
export const canReachPhone = async () =>
  (await PublicKeyCredential.getClientCapabilities?.().catch(() => undefined))?.hybridTransport !== false;

// A phone that is too far away stays at Connecting and does not say why.
const STUCK = "Did the phone stay at Connecting? It has to be right next to this computer, with Bluetooth and internet on both. Try again";

type Reach = Pick<Spares["keys"][number], "id" | "via">;
const reach = ({ id, via }: Reach): PublicKeyCredentialDescriptor => ({ type: "public-key", id: fromBase64(id), transports: via as AuthenticatorTransport[] });

export async function askPhone({ salt, keys }: { salt: string; keys: Reach[] }, instead = "use the recovery code"): Promise<SpareAnswer> {
  const still = signal();
  const publicKey: PublicKeyCredentialRequestOptions & Hints = {
    challenge: random(32),
    rpId: DOMAIN,
    allowCredentials: keys.map(reach),
    userVerification: "required",
    hints: ["hybrid"],
    timeout: PATIENCE,
    extensions: { prf: { eval: await bothForms(salt) } },
  };
  still.throwIfAborted();
  const credential = (await navigator.credentials.get({ publicKey, signal: still }).catch(refused(`${STUCK}, or ${instead}`))) as PublicKeyCredential;
  const answers = secretsOf(credential);
  if (!answers.length) throw new Error(`It did not give its key, so ${instead}.`);
  return { id: idOf(credential), answers };
}

export interface NewSpare extends SpareAnswer {
  name: string;
  via: string[];
}

const PAPER = "keep the code on paper";
export async function makePhoneKey({ salt, keys }: Spares): Promise<NewSpare> {
  const still = signal();
  const name = `CTRL vault, ${new Date().toLocaleDateString(undefined, { dateStyle: "medium" })}`;
  const made = await make(still, "cross-platform", name, await bothForms(salt), {
    rp: { id: DOMAIN, name: "CTRL" },
    user: { id: await userOf(salt), name, displayName: name },
    authenticatorSelection: { authenticatorAttachment: "cross-platform", userVerification: "required", residentKey: "required" },
    excludeCredentials: keys.map(reach),
    hints: ["hybrid"],
    timeout: PATIENCE,
  }).catch(refused(`${STUCK}, or ${PAPER}`));
  if (made.getClientExtensionResults().prf?.enabled === false)
    throw new Error("It cannot keep such a key yet. An iPhone needs iOS 18.4 or newer.");
  const via = (made.response as AuthenticatorAttestationResponse).getTransports();
  const keeper = keeperOf(made);
  const near = via.some((one) => ["hybrid", "internal"].includes(one));
  return { id: idOf(made), answers: secretsOf(made), via, name: keeper ? `in ${keeper}` : near ? "on your phone" : "on a security key" };
}

// A key that was never tried is only a hope. So it is asked once more, and has to say the
// same. Some say nothing the first time.
export async function tryPhoneKey(made: NewSpare, salt: string): Promise<SpareAnswer> {
  const { answers } = await askPhone({ salt, keys: [made] }, PAPER);
  if (made.answers.length && !answers.some((one) => made.answers.includes(one)))
    throw new Error(`It gave another key than before, so ${PAPER}.`);
  return { id: made.id, answers: [...new Set([...made.answers, ...answers])] };
}

// Every password manager puts its own number into the passkeys it makes
// (github.com/passkeydeveloper/passkey-authenticator-aaguids).
const BROWSER = "Microsoft Password Manager";
const KEEPERS: Record<string, string> = {
  fbfc3007154e4ecc8c0b6e020557d7bd: "Apple Passwords",
  dd4ec289e01d41c9bb8970fa845d4bf2: "Apple Passwords",
  ea9b8d664d011d213ce4b6b48cb575d4: "Google Password Manager",
  "53414d53554e47000000000000000000": "Samsung Pass",
  bada5566a7aa401fbd9645619a55120d: "1Password",
  d548826e79b4db40a3d811116f7e8349: "Bitwarden",
  "50726f746f6e5061737350726f746f6e": "Proton Pass",
  d345266801fd4c12926c83a4204853aa: BROWSER,
};
const keeperOf = (made: PublicKeyCredential): string | undefined =>
  KEEPERS[toHex(new Uint8Array((made.response as AuthenticatorAttestationResponse).getAuthenticatorData()).slice(37, 53))];
