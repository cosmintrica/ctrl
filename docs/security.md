# Security

## What is stored where

| Place | Content |
| --- | --- |
| `chrome.storage.local` (IndexedDB in the web app) | The encrypted vault with all entries, projects and noticed places, the encrypted activity log and sealed captures. Not encrypted: the head of the vault, see below, the secret key, settings, the state of the sync, a public list of hacked sites, and expiry dates without names (also the days on which codes to give away are lost) |
| `chrome.storage.session` (memory) | The open vault key, a login waiting for its result, notices, questions about programs and what you allowed them |
| Your private GitHub repository | The same encrypted vault, and nothing else |
| Recovery code | On paper or wherever you put it. CTRL does not keep it |
| Second key | In the password manager of a phone or on a security key. The vault has only a lock for it |

## Encryption

- The vault is compressed and encrypted as a whole with AES-256-GCM and a random
  256-bit key. The header is authenticated, so changing it is noticed, but not encrypted. So
  whoever gets to see a copy, or the synced file on GitHub, also sees how large the vault is,
  when it changed, when the master password, the recovery code and a new key for the vault were
  made, and where you keep a second key, such as "in Apple Passwords", and since when.
- Your master password goes through Argon2id (64 MiB, 3 passes) and is combined
  with a random 256-bit secret key that stays on your devices. The result
  unlocks the vault key. Someone who copies the synced file cannot guess the
  master password from it, because the secret key is missing.
- An old setup code still opens with the master password that it was made with, and with what is
  in there so does an old copy of the vault. That copy holds the same vault key as today, as long
  as nobody made a new one. So a new password alone does not keep out somebody who knows the old
  one and has both. A new key for the vault does.
- The master password that CTRL suggests is made of twelve random syllables, 76 bits. The words
  under the field, from "Easy to guess" to "Strong", are an estimate. It knows common words,
  dates, phone numbers, runs along the keyboard, short sentences and repeats. Any other word it
  tells from chance by which letters follow each other, as they do in English and Romanian. A
  word counts the same whether it is common or rare, so it cannot know that this one is your dog.
- The recovery code has 160 random bits and unlocks the vault key on its own. A
  new code locks the old one out of the vault and of every newer copy. Copies
  made before, such as old backups and old versions of the synced file, still
  open with the old code, and they hold the same vault key.
  Whoever has both can read newer copies too. When sync was on, the sync token is in there as
  well. With it they get today's file from GitHub and can give all your devices a master password of
  their own. So delete that token first: then they have only the copies in their hands. After that
  make a new key for the vault.
- **A new key for the vault**, in Settings, Security, changes all of it at once: the vault key, the
  secret key, the recovery code, the key to which logins are sealed while CTRL is locked, and the
  sync token. The keys on phones and Windows Hello are gone and have to be made again. Nothing that
  opened the vault before opens anything that is saved after that. Only the master password stays
  the same, and a device that is not connected again goes on with the old key. It takes the master
  password itself.
  - First CTRL asks GitHub about every sync token that this vault has had, for the repository of now
    and for each one where the vault was synced before. If one still gets to the repository of now,
    or GitHub gives no clear answer, nothing changes. Else a device with the old token would go on
    under the old key, and whoever has that key would read what it saves. When one gets to a
    repository of before, CTRL asks whether that is yours. Whoever has an old copy can have put one
    of their own into the shared file, and its token works for good. Over 50 old tokens or five
    repositories, which nobody has, CTRL asks once whether all of them are deleted, and then only
    about the one in use. Else whoever wrote them there could keep the vault from ever getting a new
    key. CTRL knows only the tokens that went through it, so the window asks you to delete all of them.
  - What other devices left in the shared file comes along. Which repository to sync with, and which
    keys count, never comes from there, because whoever has the old key can have written it.
  - The new vault has to open, with everything in it, before anything is written. Then it is one
    step. Whatever stops CTRL, the vault is the old one or the new one, and the same password opens it.
  - The other devices cannot read the new file and say so. Each is connected again with a setup code
    and the master password. What only that one had saved comes along then.
  - The new vault remembers the former keys, to read a device that comes back later. So whoever can
    open it can read an old copy too, if they have one.
- A backup that you restore goes on with the sync that is in it. So the other devices take over the
  new master password, as after a change on one of them, and nothing that they saved since is lost.
  Without the tick at "Sync with my other devices" sync is turned off before the vault opens, and
  GitHub hears nothing of it.
- A key on a phone is a passkey with the PRF extension. The phone turns a question into a
  secret of 256 bits after a face, a finger or its own code, and that secret unlocks the vault
  key like the recovery code does. The lock goes with the vault to every device and into every
  backup, the secret is in neither. What is said above about old copies holds for a key that
  you remove as well.
- That passkey belongs to `ctrl.alt`. A name that ends in .alt can never be a website
  (RFC 9476), so no page can ask the phone for it. Another extension that may read all
  websites could ask. It would need the question, which stands in the vault, your yes on the
  phone, and a copy of the vault.
- Windows Hello, Touch ID and Face ID use the WebAuthn PRF extension: the
  authenticator produces a key, and the vault key wrapped with it is kept only
  on that device. On Apple devices the passkey behind it is in iCloud Keychain,
  so it is as safe as the Apple account. It counts as much as the master password: it also
  lets you choose a new one, make a new recovery code and add a phone. Else whoever forgot the
  password and lost the paper would be locked out on the day the computer breaks. The setup
  code for another device, the export and erasing still take the password itself. Turning it on
  takes the password too, or in the setup the new recovery code. Else whoever finds CTRL open
  and knows the PIN of the computer could take the vault over. Turning it off takes the password
  itself. Else whoever forgot that would be locked out with one click.
- The setup code for another device holds the sync token and the secret key. It
  is encrypted with the master password through Argon2id, because it passes
  through cameras, clipboards and browser histories. A device that has the vault already takes a
  code for the repository with which it syncs. For any other one it wants its own master password
  as well, and a yes to the name of that repository. Else whoever has an old
  device or an old backup of yours could open it from its screen.
- A login noticed while CTRL is locked is encrypted to a public key. Only the
  open vault can read it. Rows for the activity log wait the same way.
- What somebody has just typed waits in memory for the answer of its site. When the lock comes
  meanwhile, it is encrypted like that as well. What is typed later waits there for a minute and
  a half at most.
- CTRL locks when nobody has used the computer for the time that you chose, whenever the computer
  locks, and with the last window of the browser, also where that goes on in the background.
- The activity log has a key of its own, made from the vault key. It is in no
  backup and is never synced, so every device knows only what happened on it.

## Web pages

- The page script works in its own world and draws in a closed shadow root.
- A page can fill in and submit a form by script. So only what somebody typed, or what CTRL or the
  browser itself filled in, is saved without asking. Anything else needs a yes, and while CTRL is
  locked it is ignored.
- A generated password is in the vault before the page gets it.
- A page gets a login only after a real click or key press, and only for its own site. Sites are
  compared with the public suffix list, so `shop.ro.evil.com` is not `shop.ro`. Ten companies that
  sign in through several addresses with one account count as one site each: Google, Microsoft,
  Apple, Amazon, Facebook, Atlassian, OpenAI, Anthropic, eBay and Steam. So a login for google.com
  is offered on youtube.com too. A login saved over HTTPS is never offered on the same page without
  it, also where a file or an older entry has that address. Another one without HTTPS counts for
  exactly its own page, and gets to such a login only by your hand or with a file that has the same
  password. That page is then offered the login with whatever password it has by now. An entry that
  knew a host only without HTTPS is for the page with it as soon as you sign in there. A device of
  your own network keeps its own.
- By itself CTRL fills in only over HTTPS, with "Fill when the page opens" turned on as well as
  where you opened an entry from CTRL. Without it somebody on the way could answer as any page and
  send a tab there, so that takes your click. An entry whose own address has no HTTPS is still
  filled in when you open it from CTRL.
- A press on what CTRL draws in a page counts once the browser has confirmed for half
  a second that it is in sight and in its place, and nobody has pressed anything meanwhile.
  Where it comes to a mouse that rests or that nobody saw going there, or to somebody who goes
  on pressing, it takes a whole second. What somebody pressed on the page before or in
  another window CTRL does not hear, so right after a page has opened it takes that second
  as well. All this starts anew when the list moves, changes its size or was covered, and when
  somebody comes back from another window or from a game that held the mouse. So a page gets
  nothing from a click that was meant for something else. A few ways are left, see [What it
  cannot protect](#what-it-cannot-protect).
- What somebody pressed too early goes dark, and gets light again as soon as a press counts.
- A dialog of a page can leave nothing else to press, and many close when somebody presses
  anything outside of them. So there the list and the notice stand within the dialog, and come back
  where the page takes them out. Where a dialog lets nothing stay, or draws itself anew each time,
  only the keys reach the list. The page hears nothing of a press on them. The rule for a press
  stays the same. Nobody gets to a notice in there with Tab, because the page could show them
  another cursor.
- Whatever a page does, the list and the notice are as large as ever. They are painted only in
  front of everything else and with the look that CTRL gave them. When something else comes to the
  front after them, they come there again, at most eight times, and have to be seen anew before a
  press counts. A page does not hear of that and cannot call it off, except where it has written
  itself anew and listens first, or where the list stands in a dialog within a shadow root of the
  page. All it can do there is make the list go away.
- A page can keep a press from CTRL, but the browser counts them all. Where CTRL has heard of
  fewer, it asks you in its own window.
- What the browser says of a field, such as "Fill in this field", lies above everything, and a
  press goes through it. A page can choose the words, and bring it back later without a word. CTRL
  does not hear of it when the field is in a shadow root or in a frame. So it always makes way for
  the list, as long as that is there, and from the first time on for a notice while the mouse is
  there. In a frame that would hold the pages around it in their place. So for a list in there it
  begins only once the browser has spoken, and while somebody scrolls or has the mouse elsewhere,
  it happens only when the browser speaks again. Then the list has to be seen anew before a press
  counts. The same goes for any page where nobody has done anything for twenty seconds. What a page
  says of the field of the list in words of its own stays, and then the list comes when somebody
  presses that field.
- Some pages write themselves anew after they have loaded. From then on the page can listen before
  CTRL does, and hide more than the browser counts, such as where the mouse was. So there CTRL
  always asks in its own window before it gives the page anything.
- In a frame CTRL cannot see when the page around moves the whole frame, and no page hears what
  somebody presses in one of its frames. So the list asks CTRL's own script in every page of the
  tab, up to ten times in a second while you are at its field, and once more when you choose. A page
  cannot call that off. The pages around the list say since when the frame has stood still. All of
  them say when somebody pressed there last, and the same rule counts. A frame that goes away says
  that too, and one that is gone without a word counts as pressed. So does every frame with a size
  that comes or goes after you went to the field, while the mouse is in one, because another can have
  been there between two questions. Nobody hears of a finger in a frame, so after one that counts
  wherever it is. Where a page around the list cannot tell, because it has no address or holds the
  frame in a closed box, or where any of them takes longer than a second, CTRL asks you in its own
  window. So it does once the browser has said of a field out there what is wrong.
- A page can also ask the browser whether a press is on its way. So a game can come in a frame just
  in time for that press and go in it, and then no question falls between and no page hears of it.
  But whenever something moves in a page, the browser says when somebody last pressed something
  there or in a frame of the same site, also in one that is gone. So once you went to a field and
  its list came, CTRL moves a spot behind that list ten times in a second. Nobody can see it, and the
  page finds nothing there but the list. The pages of its site around the list get a spot of their
  own. When you choose with the keys, so do the other ones around it and the frames where your mouse
  was, or on a touch screen all of them. No page gets one where CTRL has nothing for you, and one
  that takes it out each time is left alone after nine times. Where the browser tells of a press that
  no page has heard of, those keys are not for the list. The same goes where the browser had said
  nothing for a quarter of a second before a key, or says nothing when you choose, because a page can
  keep it from that. And a busy page hears late of what you press, so what counts is when you pressed
  it. After you have dragged something in a page, the browser says nothing more there until the page
  loads again, and it takes it for a press when the window changes its size. Then the first choice
  with the keys gives nothing, and with the next one CTRL asks in its own window.
- The arrow keys and Enter choose in the list only after somebody went to the field: with a click
  on it, with Tab or with the shortcut of CTRL. Where a page put the cursor there, they still
  belong to the page. So they do again once somebody has closed the list, or has pressed something
  in a frame while the cursor stayed in the field. No page hears what they press in another one,
  or in a message of the browser. So for whoever comes back from there, the first choice with the
  keys gives nothing, and with the next one CTRL asks in its own window, unless they go to the
  field again. Whoever was in another program, or in CTRL itself, just goes on. The page hears
  nothing of a key that the list takes.
- Where the list of CTRL is about to come, nobody can write in the field from the press until the
  next picture, so that the browser and other extensions with a list of their own wait. Only a real
  press does that. A page can see it, and learns no more from it than from the list itself, which
  comes right after that.
- A field so faint that nobody can see it gets no list and no login.
- The search of a page finds nothing of what CTRL shows there, and no font of the page is asked for
  its letters. A screen reader still reads it.
- The keyboard shortcut fills in the page that has the focus. A frame that another site
  put into its page only shows the list.
- When a form sends what is in it to another site, the list says so above the accounts, and
  names every such site. One button of it that leads there is enough, also one that nobody sees,
  because Enter takes the first one. Such a form is filled in only from the list.
- A key is saved without a question only where its maker makes keys, such as in the
  settings of GitHub but not on a page that a stranger wrote there, and at most five
  times an hour on one site. Where a program works, at most 20 keys a day go in without
  an answer. That includes those whose question nobody answered.
- The service worker takes the address from the browser and refuses vault
  commands from pages, even from a taken-over page script.

## Who is signed in

Where somebody is signed in already, CTRL looks for the name of that account, so that a site
which it finds while you browse does not stay without one. The page is a stranger. So this only
looks, little gets through, and nothing happens with it until you say so:

- **It is only a proposal.** The name stands next to the site on Today, or in the entry that you
  kept before CTRL knew it, each time with a button. Until you press that, it makes no entry and
  changes none. So the most that a page can do is to propose a wrong name for its own site.
- **Nothing but a name leaves the page.** That is one whole mail address, or one word of up to 39
  plain letters, digits, dots, dashes and underscores. What has a space in it, a card number, a
  sign that nobody sees or a letter that only looks like another one is no name, and neither is
  most of what looks like a key, a code or the address of a site. The page script decides that, and
  the worker decides it once more. CTRL shows it as text and never as a part of a page.
- **The page gets nothing.** For this CTRL writes nothing into the page, its console or its
  storage, and runs nothing that comes from it. No page can send CTRL a message or ask what it
  has read, and what a page does with its own functions does not reach CTRL's.
- **A page can feel that something took a moment**, if it measures its own time without a break.
  So a look ends after about 30 milliseconds, later only where a page was made to be slow, and
  after a click it comes at no fixed moment. The page learns from that only that CTRL may be there,
  as it does from the list at a login field. What CTRL has read was in the page anyway.
- **It looks only where a name is seldom somebody else's.** Pages are full of other people. So an
  address counts at the top of the menu with the button that signs out of this very site, once you
  have opened that at the edge of the page. An address, letters or a name on the button that opened
  it have to fit. Anywhere else it takes an address that stands alone on that button or next to the
  words on the way out, words such as "Signed in as" before it, the form on the page of your own
  account, or the mark that GitHub has for it. Nothing but that form counts from what the page
  marks as its main part, or from a table. Words such as "shared with" or "switch to" speak
  against an address, and where two that could count stand together, CTRL takes none. A page can
  still show somebody else in such a place: a mailbox that several people share, or a customer
  that is open as "Account". That is one more reason why it only proposes.
- It looks when the page has settled, when a program begins to work in it and after a real click.
  Only pages with HTTPS count, and none of your own network. One site gets one new name a day,
  and the X next to a proposal ends it for good. If the site has another name by the time you
  press the button, CTRL keeps none and asks you to look again.
- No name stays from a private window, from a site where you said never, or when "New logins and
  keys" is off. The log still says that a program worked there, without a name. While CTRL is
  locked the name is sealed like a login.
- An AI gets no proposal. A name that you took goes to it as every other user name does, see
  [AIs on this computer](#ais-on-this-computer).

## The folder of the extension

As long as CTRL is in no store, the browser runs it from a folder on your disk, and CTRL
starts a new version by itself when it finds one there. **Whoever can write into that
folder can change CTRL**, and a changed one reads the vault as soon as you open it. No
encryption helps against that. So CTRL belongs in one of these places:

- **A store.** What comes from there is signed, and the browser checks that nobody changed
  it. CTRL would have another ID then, and so an empty vault. Bring yours with an encrypted
  backup or with sync.
- **A folder where only you can write**, with nobody else in any folder above it either.
  Whoever may rename one of those can put another one in its place.

This shows on Windows who can write there, from the folder of CTRL up to the disk. Here that is
`CTRL` in your own folder. The page of the extensions shows yours under "Details":

```powershell
for ($f = "$HOME\CTRL"; $f.Length -gt 3; $f = Split-Path $f) { icacls $f }
```

An account with `F`, `M` or `W` in the last brackets can write. That should be only your own,
`SYSTEM` and `Administrators`. With `BUILTIN\Users`, `Everyone` or `Authenticated Users` it is
every account of this computer. Programs make accounts for themselves, too, such as an AI for
its sandbox. `(I)` means that a folder has the right from the one above it.

**To close it**, take the right away where it was given: at the folder that shows it without
`(I)`. All folders below follow. For `Users` on the desktop that is this, and the number is
that group in every language of Windows:

```powershell
icacls "$HOME\Desktop" /remove:g "*S-1-5-32-545"
```

A program that works in an account of its own may not find your files there any more, either.

**Or keep CTRL somewhere else.** Your own folder is closed for other accounts from the start.
Download an encrypted backup first, copy the folder of CTRL there, such as to `C:\Users\Ana\CTRL`,
and choose Load unpacked with the copy. The ID and the vault stay, because both hang on the key in
the manifest and not on the folder. **Do not press Remove for that**: it deletes the vault. The old
folder can go afterwards.

Whoever builds CTRL can copy the result there each time. But who can still change the sources can
change what you build next:

```powershell
robocopy dist\extension "$HOME\CTRL" /MIR
```

Programs that you start run as you, so they can write in all these places. A folder that takes
administrator rights is stronger, such as `C:\Program Files\CTRL`, filled from a terminal that you
opened as administrator.

## Other password managers

Settings can turn other password managers off and on again. For that CTRL needs the right to
manage extensions, which is more than a vault should have. So it has it for as long as their list
is open there, and no longer:

- The browser gives it only after a press in a page of CTRL, and asks the first time. No website
  can press there, and neither can another extension.
- CTRL gives it back when you press Done, leave the page, close it or lock CTRL, and after ten
  minutes in any case. After that one press is enough to get it again, because the browser remembers
  your yes.
- A page can end without that, as in a crash or together with the browser. Then the right goes when
  the background part of CTRL starts the next time, and after those ten minutes at the latest.
- The question of the browser stays on the screen when CTRL locks, and even when you close the page.
  If the yes comes only then, CTRL gives the right back at once.
- Only that page uses it. A website has no way to it, and neither have an AI or a command that asks
  CTRL for something.
- CTRL turns others off and on. It removes none and changes none of their settings.
- What is installed stands in that list, and nowhere else: not in the vault, not in the log.

## The web app

The one for a phone is a page like any other, on a host that you choose.

- **Whoever can change the files on that host can change the app**, and a changed one reads the
  vault as soon as you open it. The [guide](guide.md#phone) says what the host needs.
- The extension leaves that page alone, wherever it is: it shows no list there and saves nothing.
  Else it would offer to keep the master password that somebody types there. The page says that
  it is CTRL with a mark in its first line. Another page with that mark only turns the list off
  for itself.
- The app does not open inside another page. That one could lead clicks to the vault.
- It locks after five minutes in the background, and at once when somebody comes back later than
  that to an app which the phone had stopped. Only "No time limit" turns that off.
- Each tab has the vault open for itself, and its own quiet time. "Lock" closes all of them, a tab
  that stands still as soon as it goes on.
- The setup code leads a phone to the address that stands in Settings, and there you type the
  master password. So changing it takes that password or Windows Hello, it has to begin with
  https, and the window with the code names it.

## Files that you bring in

- A password goes to every address of its account. So a file adds the address of another site, or
  one without HTTPS, to an account only when it knows the password of that account, or an old one.
  Otherwise you get two entries, in whatever order the files come. Where the same page is there
  with HTTPS and without it, only the one with it counts.
- What stands in a file as one entry stays one, with all of its addresses, and a password that
  you put in there later goes to all of them too. So bring in only files that you made yourself,
  or a program of yours.
- The code of an authenticator app comes without an address, so it goes to the account with the
  same name. One that you wrote down yourself gets no address from a file. So it stays an entry of
  its own.
- The table of codes that you give away has names in it that others chose. Excel shows them and
  calculates nothing. The export for another password manager has everything exactly as it is,
  because a password has to stay what it was, so do not open that one in Excel.

## Projects

To say what a project runs on, CTRL looks at more than logins:

- On a page of a platform such as Supabase or GitHub it takes the address, the title and the
  name of the account that is signed in there. It takes no other text of the page. Of the address
  it keeps the part that says which project it is, so no search, no token and no single
  page of it stays. A repository that belongs to somebody else is not noted.
- It takes nothing while CTRL is locked, in a private window, on a site where you said
  never, and when "New logins and keys" is off in Settings.
- What it noted is in the encrypted vault and is only a suggestion. It links nothing before you
  say so, and a no stays a no.
- It reads folders only after you chose one in the window of the browser, only while that
  page of CTRL is open, and cannot write there. It opens the settings of Git, `.env` files and
  what platforms leave in a folder. From a variable it takes the name of the platform. Its value is
  compared with the keys in your vault, and stays only when you tick that CTRL shall keep
  the key.
- Nothing of this leaves the device, except inside the encrypted file of your sync.

## AIs and other programs in the browser

An AI that drives the browser clicks and types through it, and no page can tell
that from a person. CTRL looks for signs: the browser says that it is automated,
the Claude extension draws its marks, something happens in a page that is hidden,
the mouse is on its target in one jump, a key is let go at once, or a password is
there in one piece. Then these rules hold:

- The list names no accounts. A click in it opens a question in CTRL's own
  window, which no page and no other extension can reach.
- When somebody works on this computer from far away, their mouse can jump too, for example
  after a tap on a phone. CTRL cannot tell that from a program, so it asks them as well.
- A yes that gives something away takes Windows Hello or the master password, because a
  program can press a button as well. To save what was typed there, one press in that
  window is enough: the old password stays in the history.
- A yes is for one account, on one site, in one tab: for one sign-in, for an hour
  or until CTRL locks. It ends when the tab closes, when CTRL locks and when the browser
  closes. After two refusals in one tab, or four in all of them, no tab like that is heard
  for ten minutes.
- **A two-factor code can confirm more than a sign-in**, such as a payment. So a yes to a
  sign-in covers the code only in the page of the password or in the one right after it,
  for half a minute, and not once somebody is signed in. Any other code is a question of
  its own, for once, and so is the old password in a form that changes it.
- The question says so when another page holds the login as a frame, when its form sends
  the password somewhere else, and when somebody is signed in on that page already.
- CTRL fills in only what this step asks for, presses the button itself, and
  empties the field after ten seconds if the page stays. A page can change where its form
  leads once it is filled in, and needs no script for that. So CTRL looks again when the
  form is sent, whoever sends it. If it leads to another place than before, or puts the
  password into the address, nothing is sent.
- The page shows the same notice for every login and every key, whether CTRL knew it, saved
  it or has a question. Else a program could try out names and passwords there, or learn
  about an entry that is closed to it. What it was stands in CTRL's own window.
- **Where CTRL saw no hand and no program either**, it can still be you, such as on a slow
  computer or from a phone that shows you this one. So a login or a key that only adds
  something is saved like your own, with Undo, and the log says "Maybe an AI". When it would
  take the place of a password that you have, CTRL asks in its own window. On a phone it
  knows you by your thumb, which needs its time from one key to the next, and never the same.
  That says who wrote something. It gives nothing away: for that, a tap from far away gets the
  question, as said above.
- What was typed there never changes the vault by itself. When nobody answers, another
  password for a saved login joins its history as a question. One that no entry has waits
  on Today, next to the passwords that CTRL made. Only a new key is saved at once, as an
  entry of its own, because its maker shows it once.
- An entry marked "Never for AIs" is neither shown nor mentioned there. In every other tab
  it shows once a hand was seen on the mouse or the keys, and only a person's own press
  fills it. What CTRL saves by
  itself on the same site is closed as well, and so is a new key of the same maker, also
  while the closed entry is in the trash.
- A project can be closed too. Then its name shows as little as such an entry. The accounts and
  keys in it stay open, unless you close each one.

## AIs on this computer

Claude Code, Claude Desktop, Cursor and others can ask CTRL through a small program
of its own (MCP). This is off until you turn it on in Settings, and the browser asks
for its own permission then.

| An AI learns, after a yes | It never learns |
| --- | --- |
| The name, the site without the rest of its address, the username, how you sign in there, such as with Google, which company a key is from, and whether there is a password, a key or a two-factor code | Codes and old secrets. Passwords and keys, unless you turn on what is described below |
| When something expires, and how many codes of a list are left | Notes, because PINs and backup codes are in there. Tags, where a key is used, and who has a code |
| Which project uses which of them, and the address of its page on a platform, such as the one of a Supabase project | Which account it was, when you chose one for a project that it told CTRL about |
| Which passwords are weak, reused or leaked, after a yes of its own | Settings, sync, export and the recovery code |
| What AIs did through CTRL | What you did |

- An entry marked "Never for AIs" does not exist for them. A search does not find it,
  and another entry with the same password does not give it away. The token of your own
  sync is closed to them whatever its entry says.
- CTRL 2.2 and older do not know that mark, and would drop it from the file that your
  devices share. So once an entry is closed, the file asks for a newer CTRL, and a device
  that was not updated says so and stops syncing.
- The question comes in CTRL's own window, and a yes takes Windows Hello or the
  master password. It is for one call, for an hour, or until CTRL locks.
- A yes to "Let it see your accounts?" that lasts covers more than the one search: every account
  that it looks for, what your projects run on, and what AIs did in CTRL. The window says so. One
  to "Let it see which passwords are weak?" covers only that.
- **A name proves nothing.** Any program can say that it is Claude Code, so the window
  says "a program that says it is". A yes belongs to one connection, not to a name, and
  ends with it. Only the names of your accounts can be opened to every AI at once.
- One question at a time. After two refusals there are ten minutes of silence, and also
  after ten questions that programs called off themselves, because each one brings up the
  window. What was asked before that stays open and can still be answered. A no counts when
  it comes late as well: the AI hears it instead of asking again.
- "Stop all AIs" on Today and in the popup ends every permission and turns the whole way
  in off.
- **What an AI got stays with it.** It becomes part of a conversation, which goes to the
  company behind that AI, and which Claude Code also keeps in files on this computer.
  That is why no answer holds a secret, unless you turn on what is described below.

An AI can tell CTRL what your projects run on. It can only add, and each thing stands in the
window with a tick and with the account that it would be. **What it says is a claim**, and a
wrong one would put a key next to the wrong project. So look at the account where the
window asks which one it is. No right comes from a link. A program gets to use a key only
after a question about that key, and the question warns when the key belongs to
another project than the one in that folder.

An AI can also ask CTRL to sign in somewhere. It says the site and hears how it ended:

- CTRL opens the login page in a tab of its own, fills it in and presses the button. So
  the password is never in a page where that AI works, unless it controls the whole
  browser.
- The window says which page that is, with all of its address. It comes from your entry.
  Only where the entry has no login page, or one that shows no login form, CTRL takes a
  page of the same site that is open in a tab, and warns you, because an AI can have opened
  it. A yes for such a page is good for once.
- A form that sends the login to another site gets nothing, also when it begins to do so
  after CTRL filled it in. No password goes into an address, and none stays in a page that
  does not move on.
- One account is tried once at a time and at most three times in ten minutes, or the site
  could close it.
- A yes that lasts is for that program, that account and exactly that page.
- **Afterwards the AI can work in your account.** What it does there CTRL cannot limit,
  only note that it signed in.

And it can have a command run with one of your keys, instead of reading a file with keys:

- The key goes into the one variable that was asked for, in that one program, and into no
  file and no conversation. Only keys do, never the password of an account.
- The window shows the whole command, its folder, the file that starts and the key. Allow
  works only once the end of the command was in sight. Paths that a person could take for
  other ones are refused: with signs that nobody sees, spaces that nobody notices, or
  letters of two alphabets in one word. So is a word in an argument that mixes Latin letters
  with Cyrillic or Greek ones. An address has to be written as browsers show it: its site in
  small letters from a to z, or with `xn--`, and nothing that looks like a site in front of
  an `@`, where only a username stands. A long name with a known one at its beginning, such
  as `api.openai.com.somewhere.example`, or one that is spelled almost like it, is not
  refused: read a site from its end, and each letter of it.
- The program and its arguments stay apart, so nothing in them becomes a second command.
  The program must be on the PATH or a file on this computer. A planted one in the folder
  does not count.
- No key goes into a variable that tells programs what to do, such as `PATH` or
  `NODE_OPTIONS`. An AI could bring a "key" that is an order. CTRL has a list of the usual
  names for that and cannot know those of every program, so look at the variable too.
- CTRL takes the key out of what the command writes before the AI gets it, also as base64,
  in an address, in JSON, sign by sign, in short parts, and byte by byte as `xxd`, `od` and
  `hexdump` show it.
- A yes that lasts is for exactly this command in this folder with this key. It also holds
  when the files that the command uses have changed since, and the window says so.
- Settings shows what runs now. "Stop all AIs" ends it, and so do the time limit and the
  AI when it leaves or gives up. Locking CTRL does not, and what a command leaves behind in
  the background goes on. When somebody ends CTRL's own program in the Task Manager, its
  commands go on too, and then without a time limit.
- **The command itself can do anything with the key.** It can send it away, or write it in
  a form that CTRL does not know. Say yes only to a command that you understand.

It can bring a new key too, such as one that it just made for you:

- It says in which file the key is and what it is called there. CTRL's own program takes it
  out of that file, so the AI does not have to read it. What is encrypted, stands in a
  comment or is not clearly one whole value counts as not found. In program code only a
  text in quotes is a value, and in languages that CTRL does not know nothing is.
- The AI hears the same sentence whatever was wrong with the file, and only when a clear
  value there would have brought up a question. So it cannot go through a file that it may
  not read, name by name, without you noticing.
- Each key is a question of its own. The window shows the file, the end of the key and
  where it goes: into a new entry, or in place of an old key when you choose that. The old
  one stays in the history.
- The question stands for five minutes, whatever that AI does meanwhile. It goes only when
  the AI session itself ends. After a yes the key is saved, also when nobody waits for it.
  Without an answer nothing is saved, and the AI hears that nobody answered.
- An AI can also send the key itself. Then it has seen it, and the window, the log and the
  answer say so: make a new one when you can. Whether it has read the file as well, or
  wrote it itself, CTRL cannot know.
- CTRL changes no file, so the key is also still in there.
- When CTRL has that key already, an AI which may see the names hears so without another
  question. So it also learns that this key stands in that file. It hears it only about a
  key of a known issuer. Others it could guess, one try after the other. About those, and
  about entries that are closed to it, only the window tells.

**A password or a key itself** an AI can ask for only after you turned that on in Settings,
which takes the master password. Until then it does not learn that there is such a thing.
Each look is a question of its own, for one entry and for once, and never about a note, a
two-factor code, an old password or an entry that is closed to AIs. "Stop all AIs" turns
it off again. What an AI has seen stays in its conversation, so change it afterwards. To
sign in or to run a command no AI needs this.

`ctrl run` is the same for you, at a terminal. There the program gets the key and writes
what it likes, so CTRL asks for the number that this terminal shows. An AI that starts
`ctrl run` out of sight gets nothing. One that shows you a number in some other place
wants the key itself: say no.

No port is open, so no web page can reach it. The browser starts the program and lets only
this extension talk to it. The program listens on a pipe of Windows, with a name and a key
that are new every time. Both are in `%USERPROFILE%\.ctrl\bridge.json`, and each side
proves that it knows the key without sending it. This keeps out other users of the
computer, programs without access to your files, and other computers: Windows lets people
who have an account here open a pipe over the network, but they would need both. It does
not keep out a program that runs as you: what stands there is the question. The program
keeps nothing and decides nothing. Everything is decided in the extension, which trusts
it as little as any AI. The other way round, the program starts only a command that was
asked for there, and reads only a file that was named there. It also looks at the small file
`.git` in the folder of an AI, or in one that the AI names, which says what repository that is
a copy of. The extension cannot make it start or read another. A name that leads to another
computer it refuses or leaves alone, because even to look there tells that one who you are.

One more thing it does when you press Add or Remove in Settings, or type `ctrl add` in a
terminal: it puts CTRL into the settings of an AI, or takes it out. The extension
only says which AI. The place of that file and the few words that go into it are fixed in
the program, so nobody can have anything else written there. It leaves an entry called
`ctrl` that is not its own, and a file that it cannot read clearly. It keeps no copy of such a
file, because the entries of others can hold keys. For Claude Code it starts `claude mcp
add` or `claude mcp remove`. No AI has a tool for any of that, but one that runs commands
for you can type them, as it can change its own settings anyway.

## The activity log

It says which entry was used, when, on which site, by whom and how: filled in,
typed, copied, looked at, exported, or saved and changed after a page or a program
brought something new. CTRL itself writes no password, key or code into it, not even
a part of one. People type a password into the field for the name now and then, so a
name that looks like a secret is left out. A command stands there as the program gave it,
without the keys that CTRL recognizes by their shape. Another secret that somebody puts
into a command stands there too.

- What an open entry shows by itself is not in it: its notes and the two-factor code of
  the moment. Neither is what you change, delete or import by hand. The entry keeps its
  older passwords, and the trash what was deleted. Codes to give away have a list of
  their own.
- "Claude" and "A program" mean that a sign of one was there while it happened,
  and no hand on the keys. "Maybe an AI" means that CTRL saw neither a sign nor a
  hand. A program that connects to CTRL stands there under the name that it gave
  itself, with the folder it works in. A name that CTRL does not know stands in quotes,
  so that none can pass for you, and so does a folder of more than one word. "CTRL" is
  what it did by itself, because you turned on filling in as a page opens.
- Of a program it also notes where it worked, but only on sites where you have an
  account or are signed in. The rest is nobody's business and is not written down. In whose
  account that was is what the page says. The first name of an hour stays, so that no page can
  fill the log with others, and from where you said never there is none.
- Rows stay for 180 days, and for a year when a program did it. What you answered, what
  you used, what programs took, where they only looked around and what pages can cause by
  themselves are counted apart, and one site gets at most a tenth of each. So nobody can
  push out traces by making many.
- While CTRL is locked, the first 300 rows wait sealed, at most 30 of one site. Later ones
  are lost.
- Clearing it takes the master password and leaves a line that says so.

## Requests that leave the device

- Your GitHub repository, when sync is on, and when you make a new key for the vault, also if sync
  is off by then: GitHub is asked whether an old token still works. Each time CTRL looks first
  whether that is still private, also before a new device takes the vault from there. One that
  became public gets nothing more, and CTRL says so.
- Have I Been Pwned, from the first time you press "Check for leaks", and then by
  itself until you turn that off:
  - `api.pwnedpasswords.com` gets the first five characters of a SHA-1 hash, never
    the password. For a new password soon after it was saved, for all of them once
    a month.
  - `haveibeenpwned.com` says once a day which hacked site joined its public list
    last. When there is a new one, the whole list comes to the device and is
    compared here. The question is the same for everybody, so it does not tell
    where you have accounts. Neither do the links: none of them names a site.
  - Once CTRL is locked or you turn that off, it asks about no further password.
- The issuer of a key, asked about that key's own expiry or validity: GitHub, GitLab, Cloudflare,
  OpenAI, Anthropic, Hugging Face. Can be turned off, and then a key is sent only when you press the
  button for that in its entry. That is a setting of each device. A key goes only to the company
  whose address its entry has, so a token of a company's own GitLab never reaches gitlab.com.
  Without an address, a key of a shape that other servers use too goes nowhere until you press the
  button. The web app asks only GitHub.

No analytics, no error reports, no fonts or icons from other servers. The logos
are part of the app. The icon of any other site comes from the browser, which
already loaded it for the page, and is kept inside the encrypted vault. Asking a
server for icons would tell it where you have accounts.

The extension removes a copied password from the clipboard after a while, if it
is still there. A phone lets a web app do that only during a tap, so there it
happens at the next tap in CTRL, whatever the clipboard holds by then.

Windows can keep a history of what you copy (the Windows key and V) and can send it to your
other computers. An extension can neither keep a password out of that nor take it out again.
So let CTRL fill in a password instead of copying it, or turn the history off in the
settings of Windows, under System and Clipboard.

## What it cannot protect

- **A computer that is already infected.** Malware running as you can read what
  you type and what is open, and it can change CTRL itself unless that is in a folder that
  takes administrator rights.
- **A cover that the browser does not notice.** CTRL has to ask the browser whether its list
  is in sight. An animation that goes on without the page can lie over the list while the
  browser says yes, and so can something that is only there between two pictures. Where the login
  itself is in a frame, what the browser says of a field in another frame or in a shadow root can
  lie there too, and CTRL does not hear of that. So whoever controls the page of a site can still
  get your login for that site with one click on something else. A notice can be covered like that
  too, wherever it is, also by what the browser says of a field that is right again just as you
  come to it. Then one click can change the password that you have for that site, and the old one
  stays in the history. Only a picture of the page would show it, and CTRL takes none.
- **A press without a look.** Somebody who presses in one place about once a second or slower,
  or in several places in turn, and looks elsewhere can still press a list that a page has
  brought there.
- **A press that something else on the screen brings about.** CTRL sees only the page. When
  a login is in a frame of another site, a window above it that never takes the focus, such
  as a small video, can go away right before you press. A page can also hide the real mouse
  and draw another one, or lay something over a field that lets your click through.
- **What somebody presses in a frame that is gone at once.** In a frame of the same site the
  browser tells of that press. But when the next key comes within a quarter of a second, it can
  hide the press. What somebody presses in a frame of another site only CTRL's own script in there
  hears, which CTRL asks ten times in a second. A single one that comes and goes between two
  questions can take a press with it, and a page that keeps the browser busy can make that time
  longer, up to a second. So whoever controls the page of a site can, with some luck, still get
  your login for that site while you play there. On a touch screen it takes no luck when you went
  to the field with the mouse and then play with a finger in a frame of another site that goes. Of
  another window CTRL knows only when you go there straight from the page. When you are in another
  program or in CTRL first, and then in a game in another window or tab of that site, the arrows
  and Enter that you press next in the page itself can get your login, too. CTRL cannot tell a
  window of the system that a page opens and closes, such as the one for passkeys, from another
  program either. Before a press on a notice CTRL does not ask the frames at all.
- **What a site does in its own windows and frames.** When a page opens another page of the same
  site in one of those, it can listen there before CTRL does, and hide where the mouse goes. CTRL
  finds that out when the next press is in another place, or when the browser has counted a press or
  a key that CTRL did not hear of, and then it asks you in its own window. The press of a program that
  has pressed nothing else, right where your mouse was last, can still count as yours there.
- **That a list came up.** A page can notice that, and measure how wide it is. So it can learn that
  you have a login there, and about how long the name in it is. When the list is in a frame, a page
  of the same site around it can notice it too, and when you choose with the keys, every page in
  that tab can.
- **A password that you let an AI use.** Until the page moves on it stands in the
  field, and whoever controls the page could read it there. Say yes only where
  you would trust that AI with the account.
- **A key that you let a command use.** The command has it from then on, and so has every
  program that it starts. Other programs that run as you can look into its memory.
- **A program that hides.** It can leave no signs and move the mouse as a hand
  does. Then CTRL takes it for you, and the log says that it was you. One that only leaves no
  signs sees from the notice whether CTRL knew the login with which it has just signed in. The
  signs are for AIs that work openly.
- **An AI outside this browser.** What it does in a browser of its own, or with a
  key from a file, CTRL cannot see.
- **A browser that a program controls as a whole**, as test tools do. With the
  vault open it can read all of it. CTRL warns before you unlock it there, if the
  browser admits it. Better not to unlock it at all.
- **Windows Hello with your face.** A program that moves the mouse of the whole
  computer can press the button while the camera sees you. The PIN or a finger
  is safer.
- **A weak master password on a stolen, unlocked disk.** The secret key is on
  the device too, so there only Argon2id and the password itself stand in the
  way. Use the suggested phrase and BitLocker.
- **A lost device whose token still works.** Whoever knows its password gets all that is
  new, and can change the password for every device. Delete the token on GitHub first, and then make
  a new key for the vault. They cannot
  lead your other devices to a repository of their own. Each one stays where it is, says that the
  sync moved, and goes there only when you connect it yourself. CTRL 2.8 and older went along, so
  look in Settings, Sync whether the repository there is still yours.
- **What an old copy already holds.** A new key for the vault protects what you save after it. An
  old backup, or an old version of the synced file, stays open to whoever has it and what opened it
  then, and GitHub keeps such versions for whoever can use your account. A device that you did not
  connect again keeps the old key, also in the backups that you make there. One on which sync is
  turned off never hears of the new one.
- **An old name on GitHub.** CTRL knows your repository by its name. After you rename your
  account somebody else may take the old name, and with it and an old device of yours a locked
  one can be opened. Turn off sync and connect it again under the new name, on each device.
- **A phone that somebody else can unlock.** With it and a copy of the vault they can
  read everything. The same goes for the sheet of paper.
- **Your Windows PIN in other hands**, once Windows Hello is on. It opens the vault on
  this computer, and lets them choose a new master password.
- **Losing the master password, the phone and the paper.** Nobody can help, unless Windows Hello or
  Touch ID still opens the vault on one of your computers. Choose a new master password there.
- **GitHub losing or rolling back the file.** Every device keeps a full copy,
  and an old file only merges, it does not overwrite newer entries.
- **What nobody has found yet.** This code has many tests, but until now only AI has checked it, in
  several rounds. No person from outside has audited it. [status.md](status.md#what-reviews-found) says
  what those rounds found.
