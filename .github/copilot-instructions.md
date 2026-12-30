# CTRL - rules for AI agents

Read [README.md](../README.md), [docs/architecture.md](../docs/architecture.md)
and [docs/security.md](../docs/security.md) first. Write what changes for whoever uses CTRL into
[CHANGELOG.md](../CHANGELOG.md), and what nobody has tried or settled into
[docs/status.md](../docs/status.md).

## What this is

A personal password and API key vault: a Manifest V3 extension for Edge and
Chrome, and the same screens as a web app for the phone.

## Do not break

1. Secrets exist outside the engine only while someone looks at or uses one
   entry. Never log them, put them in a URL, or write them unencrypted.
2. The page script gets one login, for its own site, after a real click or key.
   Every message from it is untrusted: the worker takes the address from the
   browser, never from the message. Where a program drives the browser, or no
   hand was seen, it gets that only after a yes in CTRL's own window, which
   takes Windows Hello or the master password. There the page always shows the same
   notice, whatever CTRL made of a login or a key, or a program could try out passwords.
   Whatever hands out a secret also writes a row in the activity log, and no row ever
   holds a secret.
3. No server, account or analytics. The only requests go to the GitHub repository of the
   person, the leak check, and issuers asked about their own keys. None may
   show where somebody has accounts, so whatever is about sites comes as a whole
   list and is compared on the device.
4. The stored formats have versions. A change needs a migration and a test that
   opens a vault written by the version before it. Never change the `key` in the manifest: the
   ID of the extension hangs on it, and with that the vault of everybody who has CTRL.
5. What an AI on this computer gets is put together in `core/tools.ts`, field by
   field, and never holds a secret, a note, a tag or a person. The one exception is
   `show_secret`: off and out of sight until the person turns it on with a proof, then a
   question for each entry, each time. Every tool asks the person first, through
   `extension/asks.ts`. All of that is decided in the extension: `src/agent` only passes
   messages on. Text from an AI is shown on one line, as something that a program says.
   A key leaves the browser only for a command that the person saw whole, as a value for
   one variable. The host starts what it was asked for itself, never a command that the
   extension sends, and hides the key in the output. A new key comes in only after a yes,
   and an answer to an AI must not tell it whether a key or password that it made up is
   in the vault, or what stands in a file that it cannot read.
6. A new field of an entry needs a line in `PARTS` in `core/vault.ts`, or two
   devices lose it when they merge. The type check fails without it.
7. Losing data is worse than keeping too much: replaced passwords go to
   history, deleted entries to the trash.
8. The same sources give the same build. Nothing in it may depend on the time, the folder or the
   computer.

## How to work

- English in code, comments, docs, interface and commits. No em dashes or en
  dashes.
- Strict TypeScript, few dependencies, no framework for styles.
- The look is flat black glass, chrome for what is pressed, and one light that says what is on
  (ice, white or lime), with a silver theme beside it. Amber and red only for time and risk.
  Colors are variables at the top of `src/ui/styles.css`; the on-page notices repeat them in
  `overlay.ts`.
- One shape carries the whole look: the open ring with a key as its hand. It is
  the logo, the dial on Today and the score on Health. `core/mark.ts` draws it.
- Names, companies and projects in examples are invented. Keys in tests are put together from two
  pieces, so that nobody takes them for real ones.
- Run `pnpm typecheck`, `pnpm test` and `pnpm test:browser`. Look at the screens
  in both themes and at phone width after a visual change.
