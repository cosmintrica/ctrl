# CTRL

All your logins, API keys, codes and expiry dates in one encrypted vault on your own computer. CTRL
is an extension for Edge and Chrome. It saves a login once it has worked, fills it in where you ask
for it, and tells you before something expires.

There is no account to make and no server of ours. CTRL is new: it is in no store yet, and [only AI
has checked it so far](#who-has-checked-it).

![The first page of CTRL: a key expires in three days, a dial shows this and the next dates, and below is what to do](docs/pictures/today.webp)

## What it does

- **Saves logins by itself.** Sign in as usual. Once that has worked, CTRL keeps the login and shows
  one small notice with Undo. Another password takes the place of a saved one only after your yes,
  or where the site has asked you for both.
- **Fills them in** when you choose one under the field, in the small window of CTRL or with
  `Alt+Shift+L`. Two-factor codes too, and each login only on the site that it belongs to.
- **Notices new API keys** of over 30 issuers when a site shows one or you copy it, with the day on
  which it expires. It helps you renew them, and the old key stays in the history.
- **Reminds you** 30, 14, 7, 3 and 1 days before a key, a certificate, a domain or a subscription
  runs out.
- **Shows what is risky**, such as leaked, weak and reused passwords, and leads you to the page
  where the site lets you change one.
- **Knows what a project runs on:** which account signs in where, and which keys it needs.
- **Gives codes away** one by one, such as vouchers or the offer codes of an app, and remembers who
  has which.
- **Lets AIs work with your accounts without being shown a password.** Claude Code, Cursor and others can
  ask CTRL to sign in somewhere or to run a command with a key. You answer in a window of CTRL, and
  a yes is good for once, for an hour or until CTRL locks. It is off until you turn it on. For now it
  works only on Windows, and takes two programs that programmers use.
- **Goes with you** if you want that: one encrypted file in a private GitHub repository of your own
  keeps your devices the same. There is a version for the phone too, which you put on a web address
  of your own.

<p>
  <img src="docs/pictures/list.webp" width="540" alt="A login page with the list of CTRL under the field for the email, and two accounts to choose from">
  <img src="docs/pictures/ask.webp" width="250" alt="The window in which CTRL asks whether a program that says it is Claude Code may sign in to a site: once, for an hour, until CTRL locks, or not at all">
</p>

Everything in these pictures is invented.

## Install

CTRL runs in Edge and Chrome, version 127 or newer. Other browsers made from Chromium should do as
well, but nobody has tried them yet.

1. Download `ctrl-extension-<version>.zip` from [Releases](../../releases/latest).
2. Extract it into a folder where only you can write and where it can stay, such as
   `C:\Users\Ana\CTRL`.
3. Open `edge://extensions` or `chrome://extensions`, turn on Developer mode, choose Load unpacked
   and pick that folder.

A page of CTRL opens and leads you through the rest. The [guide](docs/guide.md) explains every step
for people who do not program: the first five minutes, bringing your passwords, a backup, a second
computer, the phone, a new version, and what to do when something does not work.

Removing the extension deletes the vault in it, so [make a backup first](docs/guide.md#remove).

## What it keeps, and where

Logins, keys, codes, notes, dates and projects are in one vault, in the storage of your browser. The
vault is encrypted as a whole with AES-256-GCM. What opens it comes from your master password,
through Argon2id, together with a random secret that only your devices have. So nobody can guess the
password from a copy of the synced file alone. The log of what was used, by you or by an AI, is
encrypted as well and stays on that one device.

Not encrypted are your settings, that random secret, the state of the sync, a public list of hacked
sites, and the days on which something expires, without what it is. CTRL needs those days to remind
you while it is locked. Whoever sees the file of the vault also sees when the master password, the code
on paper and a new key for the vault were made, and in which app the key on your phone is and since
when, but nothing of what you saved.
[docs/security.md](docs/security.md#what-is-stored-where) names every part.

Nobody can reset the master password for you. So the setup has you keep a second key, on your phone
or on paper. If somebody may have an old backup and what opened it, Settings give the whole vault a
[new key](docs/guide.md#a-new-key-for-the-vault). Once your other devices are connected again too,
nothing that you save after that opens with the old ones.

## What leaves your computer

| What | Who gets it | When |
| --- | --- | --- |
| The vault, as one encrypted file | GitHub, in a private repository of your own | Only after you turn on sync |
| The first five characters of a hash (SHA-1) of a password, never the password | [Have I Been Pwned](https://haveibeenpwned.com) | From the first time that you press "Check for leaks", until you turn off "Watch for leaks" |
| The question which sites were hacked, the same from everybody | Have I Been Pwned | Together with the line above, and then once a day |
| An API key | The company that made it, and no other: GitHub, GitLab, Cloudflare, OpenAI, Anthropic or Hugging Face | Soon after CTRL has saved it, and then once a week, to ask when it expires and whether it still works. This is on from the start, and Settings, Alerts turns it off, on each device by itself |
| The sync tokens that this vault has had | GitHub, which made them | When you make a new key for the vault, to ask whether one of them still works. Also when sync is off by then |
| A login | Its own site | When you fill it in, or let CTRL do that when the page opens |
| What you allow an AI on this computer: names, sites, user names and dates of your entries, and what a command wrote. A password or a key itself only if you turn that on as well | That program, and so the company behind it. Every AI on this computer, where you tick that | Only after you let AIs ask CTRL, and say yes in its window: for once, for an hour or until CTRL locks |

That is all. There are no statistics and no error reports, and no server is asked for the icon of a
site, because that would tell it where you have accounts. The browser holds the pages and the worker
of CTRL to this: the [manifest](src/extension/manifest.json) names every address that they may ask,
after `connect-src`.
[PRIVACY.md](PRIVACY.md) has the same with all details.

## Why it asks for each right

| Right | What CTRL does with it |
| --- | --- |
| All websites | Finds login forms and new keys in the pages that you open, saves a login that worked, and fills in the one that you chose. Notes on which sites you are signed in, and which of your projects you open |
| `scripting` | Starts in tabs that were open before CTRL was installed. While you are at a login field, asks its own script in every frame of that tab when you pressed something there last, and whether a frame was moved under your mouse. When an AI asks to sign in somewhere, looks for the login form in the open tabs of that site, and then how it ended |
| `storage`, `unlimitedStorage` | Keeps the encrypted vault, the log and your settings, also when they grow |
| `alarms` | Looks twice an hour what is due: reminders, the sync, leaks. Clears the clipboard in time |
| `idle` | Locks the vault when nobody has used the computer for a while, and when the computer locks |
| `notifications` | Tells you on the desktop what expires soon, which password leaked, and when an AI comes to one of your accounts for the first time |
| `clipboardRead`, `clipboardWrite`, `offscreen` | Copies what you ask for, and clears a copied password after 45 seconds if it is still there |
| `favicon` | Shows the icon of a site that the browser already has |
| `privacy` | One switch in Settings: whether the browser asks to save passwords too |
| `management`, only if you ask for it | Finds other password managers and turns them off or on. CTRL gives this right back when you leave that page |
| `nativeMessaging`, only if you ask for it | Talks to the small program through which AIs on this computer ask CTRL |

## What it cannot protect

- **A computer that is already infected.** What runs as you can read what you type, and can change
  CTRL itself.
- **The folder that CTRL runs from.** As long as it comes from no store, whoever can write there can
  change it. [Look who can](docs/security.md#the-folder-of-the-extension).
- **You from every trick of a page.** A login goes only to its own site, and only after you chose it:
  in the list while that was in sight, in CTRL itself or with the shortcut. ("Fill when the page
  opens" does it without you. It is off until you turn it on.) But a browser does not notice
  everything that covers a list. So whoever controls the page of a site can still get your login for
  that one site, with a click that was meant for something else.
- **What you allowed.** An AI can misuse an account that you let it into, and a command the key that
  it got.
- **A vault that nothing opens any more.** Without the master password and every other key to it (the
  phone, the paper, and Windows Hello or Touch ID on your computer) nobody gets into it, and neither
  do we.

These are the ones that matter most. All of them, and how the rest is protected, are in
[docs/security.md](docs/security.md).

## Who has checked it

Only AI, so far. AI wrote the code as well: sessions of Claude Code did that, and a person decided
what CTRL should do. In several rounds, other sessions that had not written the part in question
read it and attacked it: the encryption, what a page can do, the ways back into the vault, the codes
to give away and the part for AIs. They found many faults, and some were serious. Those are
repaired, and most repairs have a test. What could not be repaired stands in
[docs/security.md](docs/security.md#what-it-cannot-protect).

No person from outside has audited CTRL. If you do, [tell us what you find](SECURITY.md).
[docs/status.md](docs/status.md) has more of what those rounds found, and what nobody has tried yet,
such as a real Mac.

## See for yourself that it comes from this code

The same sources always give the same files, to the last byte. So you can build CTRL and compare.
You need [Node](https://nodejs.org) 22.12 or newer and [pnpm](https://pnpm.io) 10. Take the version
that you downloaded, here 2.9.0:

```sh
git clone --branch v2.9.0 https://github.com/cosmintrica/ctrl
cd ctrl
pnpm install --frozen-lockfile
node scripts/build.mjs
```

Then compare the file that you made with the one from Releases. On Windows, in PowerShell:

```powershell
Get-FileHash dist\ctrl-extension-2.9.0.zip, "$HOME\Downloads\ctrl-extension-2.9.0.zip"
```

On a Mac (and on Linux with `sha256sum` in place of `shasum -a 256`):

```sh
shasum -a 256 dist/ctrl-extension-2.9.0.zip ~/Downloads/ctrl-extension-2.9.0.zip
```

Both lines have to show the same hash. To compare the folder that your browser runs CTRL from, after
the same build:

```sh
git diff --no-index --stat dist/extension "C:/Users/Ana/CTRL"
```

No answer means no difference. Files of an older version that are still in that folder show up here,
and do nothing.

GitHub builds each release on Windows and on Linux, stops if the two differ, and signs the result.
With the [command line of GitHub](https://cli.github.com) you can ask where a file was made. It
wants you to sign in first, with `gh auth login`:

```sh
gh attestation verify ctrl-extension-2.9.0.zip --repo cosmintrica/ctrl
```

## Develop

`pnpm install`, then `pnpm build`, and load `dist/extension` as above. After another build CTRL
notices the new files the next time you open it, and starts anew by itself.

| Command | What it does |
| --- | --- |
| `pnpm build` | Checks the types, and puts the extension, the web app and the program for AIs into `dist`, with a ZIP of the first two |
| `pnpm test` | Unit tests: encryption, merge, import, detection of keys and dates, what a build gives away |
| `pnpm test:browser` | The real extension in Edge against local test sites |
| `pnpm typecheck` | TypeScript only |
| `pnpm web` | Serves the web app from `dist` on this computer only, at `http://localhost:5199` |
| `pnpm run store` | Packs the finished build for the Chrome Web Store, without the `key` in the manifest. The texts for its page are in `store/texts.md` |
| `pnpm agents` | Builds the program for AIs and sets it up on this computer. Windows only |
| `pnpm icons` | Redraws every icon of CTRL from `src/core/mark.ts` |
| `pnpm logos` | Draws the logos of all sites in `src/core/brands.txt` into one picture. Needs ffmpeg |

The browser tests, the icons and the logos need [Playwright](https://playwright.dev) from anywhere
on the computer: set `PLAYWRIGHT_MODULE` to the file URL of its `index.mjs`.
`BROWSER_CHANNEL=chrome` takes Chrome in place of Edge. `tests/browser/live.mjs` checks the
detection on real login pages with an invented login that is never sent.

Keys in tests are invented and put together from two pieces, so that no program that looks for
leaked keys takes them for real ones. A test looks after that.

How it is built is in [docs/architecture.md](docs/architecture.md), what changed in
[CHANGELOG.md](CHANGELOG.md), and what comes next in [docs/status.md](docs/status.md).

## Report a problem

Open an [issue](../../issues). Never put a password, a key, a code or a backup in it, not even in a
picture. If it is about security, [report it in private](SECURITY.md) instead.

## License

Copyright (C) 2026 cosmintrica. CTRL is free software under the [GNU General Public License, version
3](LICENSE) and no other version (GPL-3.0-only). Whoever gives it away, changed or not, has to give
the sources along under the same terms. It comes without any warranty.

What CTRL uses of others stands in `licenses.txt` of every build, with the license of each. The
logos and names of other companies belong to them and are under none of these licenses. They are
here only so that you recognize your own accounts.
