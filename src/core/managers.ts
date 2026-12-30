// Other extensions that keep passwords. Each has a list of its own for the fields that CTRL fills in. How CTRL knows
// them, and how somebody ends the list alone and keeps the rest.
export interface Manager {
  name: string;
  ids: string[]; // in the store of Chrome, from which Edge takes them too, and in the one of Edge
  alone?: string; // what to do for that, in its own words
}
export const MANAGERS: Manager[] = [
  { name: "iCloud Passwords", ids: ["pejdijmoenmkgeppbflobdenhhabjlaj", "mfbcdcnpokpoajjciilocoachedjkima"], alone: 'turn off "In-Page AutoFill" in its settings' },
  { name: "Bitwarden", ids: ["nngceckbapebfimnlniiiahkandclblb", "jbkfoedolllekgbhcbcoahefnbanhhlh"], alone: 'turn off "Show autofill suggestions on form fields" in its settings, under Autofill' },
  { name: "1Password", ids: ["aeblfdkhhhdcdjpifhhbdiojplfjncoa", "dppgmdbiimibapkepcbdbmkaabgiofem"], alone: "turn off the menu for a field in focus in its settings, under Autofill" },
  { name: "LastPass", ids: ["hdokiejnpimakedhajhdlcegeplioahd", "bbcinlkgjjkejfdpemiealijmmooekmp"] },
  { name: "Dashlane", ids: ["fdjamakpfbbddfjaooikfcpapjohcfmg", "gehmmocbbkpblljhkekmfhjpfbkclbph"], alone: "press its icon and turn off autofill for logins, under Autofill" },
  { name: "Proton Pass", ids: ["ghmbeldphafepmbegfdlkpapadhbakde", "gcllgfdnfnllodcaambdaknbipemelie"], alone: 'turn off "Login autofill" in its settings' },
  { name: "NordPass", ids: ["eiaeiblijfjekdanodkjadfinkhbfgcd"], alone: 'turn off the login details in its settings, under "Autofill controls"' },
  { name: "Keeper", ids: ["bfogiafebfohielmmehodmfbbebbbpei", "lfochlioelphaglamdcakfjemolpichk"], alone: 'choose "Show on Click" in its settings, under "KeeperFill Tool"' },
  { name: "RoboForm", ids: ["pnlccmojcmeohlpggmfnbbiapkmbliob", "ljfpcifpgbbchoddpjefaipoiigpdmag"] },
  { name: "KeePassXC", ids: ["oboonakemofpalcgghocfoadofidjkkk", "pdffhmdngciaglkoonimfcmckehcpafo"] },
  { name: "Enpass", ids: ["kmcfomidfpdkfieipokbalgegidffkal"] },
  { name: "Norton Password Manager", ids: ["admmjipmmciaobhojoghlmleefbicajg", "lcccdlklhahfmobgpnilndimkankpnkg"] },
  { name: "Avira Password Manager", ids: ["caljgklbbfbcjjanaijlacgncafpegll", "emgfgdclgfeldebanedpihppahgngnle"] },
  { name: "Zoho Vault", ids: ["igkpcodhieompeloncfnbekccinhapdb"] },
];

// The right that it takes to turn one off, and the name of the lock for whoever asks for it or has it.
export const MANAGE = "management";

// Whether an entry was brought from there. KeePassXC writes the files of KeePass.
const IMPORT = " import";
export const isFrom = (one: Manager, source = "") => source.endsWith(IMPORT) && one.name.startsWith(source.slice(0, -IMPORT.length));

// What the browser says about each extension, app and theme.
export interface Installed {
  id: string;
  name: string;
  type: string;
  enabled: boolean;
  mayDisable: boolean;
  optionsUrl?: string;
}
export interface Other {
  id: string;
  name: string;
  on: boolean;
  fixed: boolean; // whoever manages this browser decides about it
  settings?: string; // where its own settings are
  known?: Manager;
}

const LIKE = /\bpasswords\b|\bpasskeys\b|\bpassword (manager|vault|safe)\b/i;
export function othersAmong(all: Installed[], own: string): Other[] {
  return all
    .flatMap(({ id, name, type, enabled, mayDisable, optionsUrl }) => {
      const sure = MANAGERS.find(({ ids }) => ids.includes(id));
      // One from elsewhere, such as a test version. Anybody can use such a name, so it stays the one the browser shows.
      const known = sure ?? (/pass|vault/i.test(name) ? MANAGERS.find((one) => name.toLowerCase().startsWith(one.name.toLowerCase())) : undefined);
      if (id === own || type !== "extension" || !(known || LIKE.test(name))) return [];
      return { id, name: sure?.name ?? name, on: enabled, fixed: !mayDisable, settings: optionsUrl || undefined, known };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
