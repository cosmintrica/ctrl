// What is wrong, worst first, and one score for all of it.
import { ArrowUpRight, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { healthScore, healthWord, HOW } from "../core/health";
import { useClient, useSnapshot } from "./client";
import { OldLeaks, Pwned } from "./leaks";
import { ItemRow, Ring, useAction } from "./parts";
import { Row, WatchLeaks } from "./settings";
import { ISSUES, ORDER } from "./today";

export function Health({ onOpen }: { onOpen: (id: string) => void }) {
  const { engine } = useClient();
  const { data } = useSnapshot();
  const { busy, error, run } = useAction();
  const [result, setResult] = useState("");
  const { settings: { watchLeaks }, watched } = data;
  const items = data.items.filter((i) => !i.deletedAt);
  const score = healthScore(items);
  const groups = ORDER.map((issue) => ({ issue, hit: items.filter((i) => i.issues.includes(issue)).sort((a, b) => (a.days ?? 0) - (b.days ?? 0)) })).filter((g) => g.hit.length);
  const check = () =>
    run(async () => {
      const { checked, leaked, hacked } = await engine.checkLeaks();
      setResult(`${checked} ${checked === 1 ? "password" : "passwords"} checked, ${leaked || "none"} found in leaks.${hacked ? ` ${hacked} on hacked sites.` : ""}`);
    });
  return (
    <div className="view health">
      <section className="hero black score">
        <Ring part={(score ?? 0) / 100} size={168} width={17}><b>{score ?? "?"}</b></Ring>
        <div className="hero-text">
          <h1>{score === null ? "Health" : healthWord(score)}</h1>
          <p>{score === null ? "Save a password or a key, and CTRL tells you how safe it is." : HOW}</p>
          <div className="actions">
            <button type="button" className="btn main" disabled={busy || !items.some((i) => i.hasSecret)} onClick={() => void check()}><ShieldCheck size={18} /> {busy ? "Checking" : "Check for leaks"}</button>
            <span>{error || result || (watched?.passwords ? `Last checked on ${new Date(watched.passwords).toLocaleDateString(undefined, { day: "numeric", month: "long" })}.` : `Sends five characters of a scrambled password, never the password.${watchLeaks === null ? " After that CTRL looks by itself." : ""}`)}</span>
          </div>
        </div>
      </section>
      <div className="groups">
        {groups.map(({ issue, hit }) => (
          <section key={issue} className="card">
            <h2>{ISSUES[issue].label} <em>{hit.length}</em></h2>
            <p className="quiet">{ISSUES[issue].why}.</p>
            <div className="list">{hit.map((item) => <ItemRow key={item.id} item={item} onClick={() => onOpen(item.id)} />)}</div>
          </section>
        ))}
        <OldLeaks items={items} onOpen={onOpen} />
        <section className="card">
          <h2>Leaks</h2>
          <WatchLeaks />
          <Row title="An email when your address turns up" text="Have I Been Pwned writes to you when it finds your email address in a new leak. That is free.">
            <a className="btn" href="https://haveibeenpwned.com/NotifyMe" target="_blank" rel="noreferrer">Sign up there <ArrowUpRight size={17} /></a>
          </Row>
          <p className="quiet">The list of hacked sites comes from <Pwned />, CC BY 4.0.</p>
        </section>
      </div>
      {!groups.length && items.length > 0 && <p className="quiet center">Nothing to fix. Everything looks healthy.</p>}
    </div>
  );
}
