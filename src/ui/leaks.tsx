// What is known about hacked sites: on an entry, and on Health the ones where only
// the person knows whether the password is newer.
import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import type { ItemView } from "../core/vault";
import { useClient } from "./client";
import { Logo } from "./logo";

const month = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: "long", year: "numeric" });
export const Pwned = () => <a className="link" href="https://haveibeenpwned.com" target="_blank" rel="noreferrer">Have I Been Pwned</a>;

// A password that is known to be on a list has to go, however old it is.
export const inDoubt = ({ leak, issues }: ItemView) => leak?.password === "maybe" && !issues.includes("breached");

function useNewer() {
  const { engine } = useClient();
  return ({ id, leak }: ItemView) => void engine.patch(id, { madeAfter: leak!.date });
}

// `change`: how to get to a new password.
export function LeakNote({ item, change }: { item: ItemView; change?: ReactNode }) {
  const newer = useNewer();
  const { leak, issues, hasSecret } = item;
  if (!leak) return null;
  const when = month(leak.date);
  const probably = leak.unsure ? " probably" : "";
  const hacked = `${leak.domain} was${probably} hacked in ${when}.`;
  const sure = issues.includes("exposed");
  if (!sure && !inDoubt(item))
    return (
      <p className="meta">
        {leak.passwords ? `${hacked}${hasSecret ? "" : " This entry has no password."}` : `${leak.domain}${probably} leaked ${leak.data.slice(0, 4).join(", ").toLowerCase() || "data"} in ${when}, but no passwords.`} Source: <Pwned />
      </p>
    );
  return (
    <ul className={sure ? "flags late" : "flags"}>
      <li>
        <TriangleAlert size={18} />
        <span>
          <b>{hacked}</b> {sure ? "Passwords were taken while you used this one. Change it on the site." : "Passwords were taken. If yours is from before that, change it on the site."}
          {change}
          <span className="leak-end"><button type="button" className="link" onClick={() => newer(item)}>Mine is newer</button><span>Source: <Pwned /></span></span>
        </span>
      </li>
    </ul>
  );
}

export function OldLeaks({ items, onOpen }: { items: ItemView[]; onOpen: (id: string) => void }) {
  const newer = useNewer();
  const doubts = items.filter(inDoubt).sort((a, b) => (a.leak!.date < b.leak!.date ? 1 : -1));
  if (!doubts.length) return null;
  return (
    <section className="card">
      <h2>Is your password newer? <em>{doubts.length}</em></h2>
      <p className="quiet">These sites were hacked and passwords were taken. If yours is from before that, change it.</p>
      <div className="list">
        {doubts.map((item) => (
          <div key={item.id} className="row">
            <button type="button" className="row-main" onClick={() => onOpen(item.id)}>
              <Logo item={item} />
              <span className="row-text"><b>{item.title}</b><span>{month(item.leak!.date)}</span></span>
            </button>
            <button type="button" className="btn small" aria-label={`My password for ${item.title} is newer`} onClick={() => newer(item)}>It is newer</button>
          </div>
        ))}
      </div>
    </section>
  );
}
