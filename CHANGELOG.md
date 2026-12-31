# What changed

The newest version is on top. The number stands in Settings, About. Every version opens the vaults
of the ones before it.

## 2.9.1, December 31, 2026

- After you come back from another window, tab or page, or from a message of the browser, the arrow
  keys and Enter give a login only once you have gone to the field again. Else CTRL asks you in its
  own window. Before, a page could open a small game there and close it again, and what you pressed
  next could give it your login for its site. Whoever was in another program, or in CTRL, just goes
  on.
- The same goes for a game in the page itself. A page could bring one right when you pressed there,
  and take it away in that very press, so that CTRL did not hear of it. Now the browser tells CTRL of
  such a press. After you have dragged something in a page, or its window has got another size,
  choose twice with the keys. The second time CTRL asks you in its own window. What it still cannot
  see is in `docs/security.md`.
- A list that was open when CTRL got locked no longer goes on showing the names of your accounts. It
  offers to unlock CTRL, and the names come back after that.
- With a finger, frames that have no size no longer make you tap the list twice. Pages with ads have
  many of those.

## 2.9.0, December 30, 2026

The first version that everybody can download, and whose code everybody can read.

- The whole vault can get a new key, in Settings, Security. That is for the day on which somebody may
  have an old copy and what opened it: nothing that you save after that opens with the old password,
  code, phone or backup. Everything in the vault stays, and your other devices come back with one
  setup code.
- A sync token that you renew in its own entry goes on with the sync. Before, only the field in
  Settings did that.
- A token that CTRL saves from GitHub's page, and that you then use for the sync, stands in the vault
  once and no longer twice.
- Settings are in tabs. A new one, About, says what leaves your computer, which version you have and
  whose work is in it.
- Locking the computer locks CTRL, whatever time you chose. It did not when CTRL was to stay open
  until the browser closes. That choice is called "No time limit" now.
- The version for the phone locks after five minutes in the background, also when the phone had
  stopped it meanwhile.
- The small window of CTRL opens with `Alt+Shift+K`. The browsers keep `Alt+Shift+C`, which it asked
  for before, to themselves.
- Restoring a backup says what it does to your other devices, and a tick decides it: they take over
  the new master password, or the backup opens alone and nobody else hears of it.
- Settings say that the token still works after you turned sync off, and what the file for another
  password manager does not have in it.
- No device follows the sync to another repository by itself. It says that the sync moved and stays
  where it is, until you connect it there.
- When an AI asks to see your accounts, the window says everything that a yes for an hour shows it.
  A yes to see which passwords are weak covers only that.
- In the version for the phone, Lock closes every tab in which CTRL is open.
- Once CTRL is locked, or you turn it off, it asks about no further leaked password or key.
- A new device looks whether the repository is private before it takes the vault from there.
- The trash and the log lose what is too old at the unlock, not only when something is saved.
- A password that you type at a login no longer takes the place of the saved one by itself, because
  it can be a wrong one. CTRL asks first.
- A new one does that only when the page asked for the old one too and got what is in your vault.
  Else CTRL asks, because a page can also want a PIN, or a password for a database or a link.
  Before, those took the place of the one of your account. If you do not answer, the new password
  waits in the entry.
- A PIN or a code word that a login asks for next to the password is no new password any more. It
  could take the place of the password in the vault. CTRL fills in the rest and leaves the PIN to
  you.
- "Never for this site" can be taken back. Settings, Browser lists those sites.
- When two devices give the same entry two different names before they sync, both accounts stay,
  each with its own password. One of the names was lost before.
- Where a page opens its fields only for the cursor, one choice fills in the name and the password,
  also from the small window, with the keys and from the entry.
- While Windows Hello asks, the button says that CTRL waits for it, and the master password still
  opens the vault.
- A press on a notice brings up CTRL's window with the question about that site. One that was open
  already came up with another site's question before, and "Update" there changed that account.
- CTRL hears of what you press in the frames of a page, such as in a small game there. Before, that
  page could bring the list to where you were about to press, and so get your login for its site.
- A window or a frame that a page opens itself can no longer hide from CTRL that a program moved the
  mouse. Before, a press of that program counted as yours there.
- What the browser says of a field, such as "Fill in this field", no longer lies over the list when
  that field is in another part of the page. A page could choose the words, and a press on them gave
  it your login for that site.
- CTRL no longer calls its program for AIs old when that is newer than the extension.
- CTRL no longer starts anew, and locks, without need when the browser has just ended its background
  part.
- CTRL is free software under the GPL, version 3, and says so in `licenses.txt`, next to the
  licenses of everything that it uses.
- The same sources always give the same files, so anybody can check that a download comes from them.
- There is a ZIP with the version for the phone as well, so nobody has to build it.
- A build stops when it finds a key, a name, a folder or a note in it that nobody else should see.

## 2.8.0, December 30, 2026

- Settings turn other password managers off and on again, so that their lists no longer lie on top
  of the one of CTRL.

## 2.7.0, December 30, 2026

- The list of CTRL comes first and alone. Its x gives the others their turn for ten minutes.
- The list and the notices also come in dialogs, on pages that write themselves anew and in forms
  whose fields have odd names.

## 2.6.2, December 30, 2026

- Windows Hello opens the vault right in the small window.

## 2.6.1, December 29, 2026

- Nothing of CTRL is left in the list of errors that the browser keeps about each extension.

## 2.6.0, December 29, 2026

- Repairs of what two rounds of security reviews found, most of all in the ways in which a page can
  lead a click or a key to the list.
- CTRL finds the accounts in which you are signed in and proposes their names.
- One login brings one notice.
- "Change it on the site" leads from a weak or leaked password to a new one.
- By itself CTRL fills in only over HTTPS.

## 2.5.0, December 28, 2026

- A second key for the day on which you forget the master password: on a phone, on paper or through
  Windows Hello.
- A better measure of how hard a password is to guess.

## 2.4.0, December 28, 2026

- Projects: what each one runs on, with its accounts, keys and places on platforms.
- Buttons that put CTRL into the settings of six AIs, and take it out again.
- The look of today, flat black glass and one light, and a silver one.
- A login that was lost now and then, because the next page was faster, is no longer lost.

## 2.3.0, December 28, 2026

- AIs on this computer can ask CTRL over MCP to sign in or to run a command with a key. `ctrl run`
  does the same for you in a terminal. Windows only.
- CTRL notices programs that drive the browser, and asks you before they get anything.
- Activity says what was used, when and by whom.
- Health finds leaked passwords and hacked sites.

## 2.2.0, December 27, 2026

- Codes to give away, such as vouchers and offer codes, from a file, a table of Excel or a pasted
  list.

## 2.1.0, December 27, 2026

The first version of CTRL as it is today: an encrypted vault in the browser that saves logins and
API keys by itself, reminds you before something expires, brings passwords from other managers,
keeps devices the same through a private GitHub repository, and has a version for the phone.
