# Texts for the Chrome Web Store

What the page of CTRL in the store says, and what its form asks. `pnpm run store` takes the name and
the summary from here, and `tests/store.test.mjs` checks that every permission has its reason.

## Name

CTRL: Password and API Key Vault

## Summary

Keeps logins and API keys encrypted on your computer. Fills in logins, and tells you what expires and which password leaked.

## Description

CTRL keeps your logins, passwords, API keys and codes in one encrypted vault on your own computer. It fills in the logins for you, and tells you before something expires and, if you want that, when a password leaks. There is no account to make and no server of ours.

WHAT IT DOES

• Saves a login once it has worked, and brings up its list right where you sign in. You choose, it fills in. Two-factor codes too.
• Notices a new API key when a site shows it to you, from more than 30 makers. It keeps the key, what uses it and the day it expires.
• Shows first what needs you: a password that leaked, a key that expires next week, a domain to renew. It reminds you 30, 14, 7, 3 and 1 days before, and on the day.
• Makes strong passwords, and takes you to the page where a site lets you change an old one.
• Knows what a project runs on: which services it uses, which account signs in there, and which of its keys expire next.
• Hands out codes, such as free months or vouchers, one by one, and remembers who got which.
• Brings in what you have in your browser, on your iPhone or Mac or in another password manager, and from CSV, Excel and .env files.

HOW IT KEEPS THEM SAFE

• Encrypts what you save with AES-256. The key comes from your master password and from a second secret that only your devices have. Only the days on which something expires can be read without it, but not what expires then, so that CTRL can remind you while it is locked.
• Opens with Windows Hello or Touch ID. A phone or a code on paper lets you in again if you forget the master password.
• Fills in a login only on the site that it belongs to, never on one that only looks like it.
• Locks by itself, and empties the clipboard after you have copied a password.
• Asks the company that made an API key when it expires, and sends that key to nobody else. You can turn that off.
• Asks Have I Been Pwned about leaks if you want that. It gets five characters of a scrambled password and never the password.
• Syncs only if you want that. Then one encrypted file goes into a private GitHub repository of your own.

IF YOU WORK WITH AI

Claude, Cursor, Codex and others on your computer can ask CTRL for what they need. You answer in a window of CTRL: for once, for an hour or until it locks. They can sign in somewhere or run a command with your key without being shown the password or the key. This is off until you turn it on. For now it needs Windows and a small program that comes with the source of CTRL.

WHAT IT NEEDS TO SEE

CTRL reads the pages that you open, because a login form or a new key can be on any of them. It notes on which sites you are signed in, where you used an account or a key, and the pages of your projects, so that you can look it up. All of that is encrypted, in your vault or in a log that never leaves your computer. Nothing is sold, there are no ads and no statistics, and nothing goes to whoever makes CTRL.

GOOD TO KNOW

It needs Chrome or Edge 127 or newer. Nobody independent has audited it yet. Keep your recovery code on paper or add your phone: if you lose the master password and every other key, nobody can open your vault, and neither can we.

## Category

Privacy & Security

## Language

English

## Single purpose

CTRL is a vault for the secrets of one person. It saves their logins, API keys and codes, fills in the logins and hands over the rest where that person allows it, and warns before something expires and when a password leaks.

## Reasons for the permissions

### alarms

Runs the timers of CTRL. One of them looks twice an hour whether a reminder is due, whether another device has changed the vault, and whether it is time to ask about keys and leaks again. The others empty the clipboard after a copied password, forget a login that somebody typed on a page while the vault was locked, put a new password about which nobody answered into its entry, and give the optional management permission back after ten minutes at the latest.

### clipboardRead

After somebody copies a password with CTRL, the clipboard is emptied when the time that they chose is over, but only if that password is still in it. To find out, CTRL reads the clipboard once at that moment and compares. Anything else in there stays as it is. What was read is not kept and goes nowhere.

### clipboardWrite

For the copy buttons beside a password, a user name, a code or an API key, and to empty the clipboard again after a copied password.

### favicon

Shows the icon of a site beside the login for it. It comes from what the browser has already, so no site and no other service is asked for it.

### idle

Locks the vault when nobody has used the computer for the time that the user chose, and at once when the computer is locked.

### notifications

Says when a key, a password or a subscription is about to expire, when a saved password turns up in a leak, and when an AI program comes to one of the accounts for the first time. One switch in the settings turns these notices off.

### offscreen

A service worker cannot reach the clipboard. A page that nobody sees exists for a moment to empty it after a copied password, and is closed again.

### privacy

For one switch in the settings, "Browser asks to save passwords too". It turns the offer of the browser to save passwords (passwordSavingEnabled) off or on, so that nobody is asked twice. CTRL changes it only when the user presses that switch, and touches no other privacy setting.

### scripting

Starts the two scripts of CTRL in tabs that were open before it was installed, so that nobody has to reload them, and the first of them in frames without an address while the user is at a login field in their tab. It also runs short functions from the package that ask those scripts for something: in the tab of a login whether the sign-in worked, while the user is at a login field, in every frame of that tab when somebody pressed something there last and whether a frame was moved under the mouse, and, when an AI asks to sign in somewhere, in the open tabs of that site whether there is a login form. No code comes from outside the package.

### storage

Keeps the encrypted vault, the encrypted log of what was used, and the settings on this computer. While the vault is open its key is in the session storage, which is only in memory.

### unlimitedStorage

A vault with thousands of entries, their icons and their old passwords can grow over the usual 10 MB. If it could not be written then, somebody would lose a password.

### management

Optional. CTRL asks for it only when somebody presses "Look for them" under "Other password managers" in the settings. It then lists the other password managers that are installed, and one press turns one of them off or on again, because two lists under the same field are in each other's way. CTRL gives the permission back when that page is left. It never removes an extension.

### nativeMessaging

Optional. CTRL asks for it only when somebody turns on "Let them ask CTRL" in the settings. It then talks to a small program on the same computer, through which AI programs such as Claude or Cursor can ask for something from the vault. The user answers in a window of CTRL: for once, for an hour or until CTRL locks.

### Host permissions

A login form, a page for a new password or a page that shows a new API key can be on any site. So CTRL looks at the pages that the user opens. It finds those forms, offers the logins of that site (a few companies with one account for several addresses, such as Google with YouTube, count as one site), fills in what the user chooses, saves a login that worked and notices new keys. It also notes on which sites the user is signed in, where a saved account or key was used, and the pages of their projects on platforms such as GitHub. What it finds stays encrypted, in the vault of the user or in a log that never leaves the computer. Only an API key is sent to the company that made it, to ask when it expires. CTRL needs the permission for that address too, and for Have I Been Pwned and GitHub when somebody turns on the leak check or the sync.

## Remote code

No, CTRL does not use remote code. All of its code is in the package, including the WebAssembly for Argon2id, which is why the policy for its pages has wasm-unsafe-eval.

## Test instructions

No account is needed. 1. After the install a page of CTRL opens. Press "Create my vault", then "Suggest one", type that password again and press "Create vault". Press "Show the code", tick the line below it, and press "Continue" and "Skip this for now". 2. Press "Add" and save an account for any site with a login form. 3. Open that site and click into its first field: the list of CTRL comes up below it. The optional permissions are asked for only in Settings, AIs ("Let them ask CTRL", Windows only) and in Settings, Browser ("Look for them").

## Data usage

Tick these. CTRL handles them on the computer of the user, and `PRIVACY.md` says what else happens
to them:

- Personally identifiable information: user names and e-mail addresses of logins
- Financial and payment information: payment cards that somebody brings in from another password manager
- Authentication information: passwords, API keys, two-factor secrets
- Web history: the sites where somebody is signed in or used a saved account or key, and the pages of their projects
- User activity: clicks and typing, only to tell a person from a program and a press for CTRL from one for the page, and not kept
- Website content: login forms and new keys in the pages

Leave these empty: health information, personal communications, location.

Then tick all three sentences below: not sold or handed to others outside the approved uses, not used for anything else than the single purpose, not used to find out whether somebody gets credit.
