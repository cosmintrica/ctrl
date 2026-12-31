# Where CTRL stands

As of December 31, 2026. What changed from one version to the next is in the
[changelog](../CHANGELOG.md).

## What is tested

At 2.9.1 there were 961 unit tests and 356 checks with the real extension in a hidden browser, the
same in Edge and in Chrome on Windows. The sites, the other programs and GitHub are stand-ins on the
same computer.

- **Every day:** the setup, locking, saving a login in one step, in two, by script, in a frame and
  in a dialog, a question before another password takes the place of a saved one, undo, filling by
  mouse, keys and finger, two-factor codes, a new password, imports, a backup, reminders.
- **Keys and devices:** the recovery code, a key on a phone that the browser pretends, Windows Hello
  with a virtual reader, sync between two browsers and the web app, a device that still has the old
  password, offline use, and a new key for the whole vault, also when something stops it in the
  middle.
- **Pages that want more than they should get:** scripted logins, names that only look alike, hidden
  fields, lists that a page moves, covers or enlarges, clicks and keys that were meant for something
  else, forms that send a login elsewhere, pages that write themselves anew.
- **Programs and AIs:** the marks of an AI in the browser, clicks without a hand, the real program
  for AIs with ones that lie about their name, ask ten times at once or leave while a command runs.
  At the end everything that they got is searched for secrets.
- **Accidents:** a lock in the middle of anything, a worker that the browser puts to sleep, a full
  storage, closed tabs, and an update from each version that came out before.
- **The screens:** every one of them is measured for hard to read text, overlaps, cut text and
  sideways scrolling, on a computer, in half a window, in the small window and on phones from 320 to
  430 pixels, in black and in silver.

Most rules were also taken out one by one, more than 500 of them. For each a test failed, except for a
few that a second rule covers.

With an invented login that was never sent, CTRL reads the real login pages of GitHub, Google,
Facebook, LinkedIn, Discord, eMAG, Steam, Netflix, Dropbox, Atlassian, Twitch, Yahoo and Vercel.
GitLab, Cloudflare, Reddit, PayPal, OLX, Netlify, Docker and npm showed a robot check or an error to
the test browser, so nobody knows about those.

## What reviews found

All of them were done by AI, by sessions that had not written what they looked at. No person from
outside has audited CTRL.

- **The codes to give away:** 16 faults, 6 of them serious, such as a person who disappeared from
  the record.
- **The part for AIs, the log and the leaks:** 68 faults in four reviews, such as a form that turned
  to another site once the login stood in it, or a key that got through when a command printed it
  byte by byte.
- **The second key:** 12 faults, and 7 more in the repairs, one of them serious each time. Whoever
  knew the PIN of the computer could turn on Windows Hello in a vault that stood open, and change
  every key to it.
- **The whole of 2.3.0, in two rounds:** the encryption held, and nothing was sent in plain. What a
  page could do with a click or a key that was meant for something else took the most repairs.
- **The whole of 2.8.0, before anybody could read the code:** CTRL stayed open when the computer was
  locked and no time limit was set, and on a phone that had stopped it. A wrong password took the
  place of the right one, which was then only in the history, when somebody closed the page in time.
  So did a PIN that a login asked for next to the password. And an old copy, together with what
  opened it, also gave the key of the newer ones. Now the whole vault can get another key. What
  somebody pressed in a frame, such as in a small game, could choose in the list of the page around
  it, and now the list asks the frames.
- **That new key:** it was stopped at every step, by a lock, by another device and by somebody with
  an old copy. That found eleven faults, such as a token that still worked for a repository which the
  sync had left, or so many old tokens, written there by somebody else, that asking about them never
  ended. After that, 88,796 random steps of several devices and a thief went through without one.
- **Who is signed in:** 189 pages made to fool it. At first most of them gave the name of somebody
  else, so CTRL now looks in few places and only proposes a name. Six of those pages still get a
  wrong one, such as a mailbox that several people share.
- **What somebody presses elsewhere, after 2.9.0 was out:** a small game that a page opened in
  another window or tab, and closed again, could still lead the next keys to its list. So could
  another page in the same tab, and a message of the browser. Whoever comes back from there now goes
  to the field again, or CTRL asks. All the rules about such presses were taken out once more, one
  by one, and for four of them no test failed. But without two of those, a page that keeps the
  browser busy got the login after all. So all four stay, and that page is in the tests now. Then a
  page brought its game in the very press and took it away in it, so that no page heard of that. The
  browser knows of it, so CTRL asks the browser now. At first that also kept the login from people
  who had just typed their name, on any page that takes a moment for each key. That is in the tests
  as well.

These are repaired, and most repairs have a test. What could not be repaired is in
[security.md](security.md#what-it-cannot-protect).

## What nobody has tried yet

- A Mac, and Linux. Only the part for AIs belongs to Windows, and a test looks at what CTRL says on
  a Mac, but nobody has run it on one.
- A key on a real phone. It was tried once with an iPhone: Windows showed the code, and the phone
  stayed at "Connecting", because it was far away from the computer. So that a phone keeps a key for
  `ctrl.alt` is known only from how passkeys are described. If one does not, CTRL says so before it
  counts on it.
- Touch ID, Face ID, and Safari itself with the version for the phone.
- The real export files of each password manager. The importers follow the documented formats, with
  sample files.
- The real GitHub, in the tests. They use a copy of its file service.
- Claude Code, Claude Desktop and Cursor themselves with a real vault. The tests speak their
  language, but they are not them. The same goes for `ctrl run` in a real window of a terminal, with
  a program that stays and is typed into, and for the settings of Gemini CLI and VS Code as their
  programs write them.
- A file of codes as App Store Connect or Play Console writes it. Neither company documents its
  columns, so the reader does not depend on them.
- The pages of platforms with a real account, for [projects](guide.md#projects). One whose address
  is wrong or has changed is only not noticed.
- What issuers really answer for a key that was taken back.
- Passwords that Edge fills in by itself. In Chrome they count as typed.
- The rhythm of a real thumb on a phone that shows this computer. The tests play one.

If you have tried one of these, [tell us](../../../issues) how it went.

## Known, and not settled

None of these loses a password or lets anybody in. What does let somebody in is in
[security.md](security.md#what-it-cannot-protect).

- A list for a login in a frame takes no press while the page around it has something of its own in
  front.
- Whether the program for AIs is old is told by its version number and not by what is in it. For a
  version that was released that is the same.
- A page can ask for the password of the account and for a new one of something else, for example
  of a database, without saying so. Then CTRL takes the new one for the next password of the
  account. The notice says "Updated" and has Undo, and the old one stays under "Earlier passwords".
- When one device moves the sync, and another one makes a new key for the vault before it hears of
  that, CTRL does not ask GitHub about the repository that only the first one knew. The window asks
  you to delete every token of CTRL anyway.
- When two devices give one entry two names before they sync, it becomes two accounts. If a third
  device renames or deletes one of them meanwhile, a password can end up under the other name. In a
  trial that was 5 of 20,000 random orders. The password is still there.

## What comes next

- A store. Then the browser updates CTRL by itself and checks where it comes from.
- A check by a person from outside.
- An easier way to the version for the phone than putting it on a host of one's own.
- The part for AIs without Node and the source code, and not only on Windows.
- Passkeys. CTRL recognizes them as a way to sign in and cannot keep them.
- A way to notice a cover over the list that the browser does not see. A picture of the page, taken
  when somebody presses, would show it. In a trial that took 20 to 45 milliseconds.
- When a program asks for a login on a page without HTTPS, the window of CTRL could say that, as it
  does for a form that sends to another site.
