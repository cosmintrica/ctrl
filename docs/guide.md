# Guide

How to install CTRL and use it. You do not have to know how to program for this. What stands in
quotes is a button or a word that you find on the screen exactly like that.

- [What you need](#what-you-need)
- [Install](#install)
- [The first five minutes](#the-first-five-minutes)
- [Every day](#every-day)
- [Bring your passwords](#bring-your-passwords)
- [A backup](#a-backup)
- [Several computers](#several-computers)
- [Phone](#phone)
- [A new version](#a-new-version)
- [Remove](#remove)
- [If you forget the master password](#if-you-forget-the-master-password)
- [A new key for the vault](#a-new-key-for-the-vault)
- [When something does not work](#when-something-does-not-work)
- [Report a problem](#report-a-problem)

And when you want more of it:

- [Beside other password managers](#beside-other-password-managers)
- [API keys](#api-keys)
- [Projects](#projects)
- [Codes to give away](#codes-to-give-away)
- [AIs](#ais)

## What you need

- A computer with Edge or Chrome, version 127 or newer. CTRL is made and tested on Windows. It
  should run on a Mac as well, but nobody has tried it there yet. Safari and Firefox cannot load it.
- A phone or a sheet of paper for a second key. It lets you back into your vault when you forget the
  master password, on a new computer too.
- About ten minutes.

## Install

CTRL is in no store yet. So you download one file, put what is in it into a folder, and show the
browser that folder.

1. **Download it.** Open [Releases](../../../releases/latest) and press the file whose name begins
   with `ctrl-extension-` and ends with `.zip`. It stands under "Assets". What is called "Source
   code" there is for programmers.
2. **Extract it** into a folder that can stay, because CTRL runs from there.
   - On Windows press the file with the right button of the mouse and choose "Extract All". A window
     shows a place, such as `C:\Users\Ana\Downloads\ctrl-extension-2.9.1`. Write `C:\Users\Ana\CTRL`
     there instead, with the name that yours has where Ana stands, and press "Extract".
   - On a Mac open the file with a double click. Safari has often done that already. Call the folder
     that appears `CTRL`, and move it into your own folder, the one with the house.
3. **Open the page of the extensions.** Write `edge://extensions` or `chrome://extensions` where the
   address of a page stands, and press Enter.
4. **Turn on "Developer mode"**, in Edge at the bottom left, in Chrome at the top right. It sounds
   like something for programmers. Here it only means that an extension may come from a folder.
   Leave it on, or Chrome turns CTRL off the next time it starts.
5. **Press "Load unpacked"** and choose the folder `CTRL` itself. The window for that shows only
   folders, so this one can look empty. If the browser says that the manifest is missing, it was
   another folder: the right one has a file called `manifest.json` in it.
6. **Put CTRL where you see it**, if it is not there by itself. Press the piece of a puzzle beside
   the address, and then the pin next to CTRL. In Edge it can be an eye.

Meanwhile a page of CTRL has opened by itself. It leads you through the rest.

Two things to know about that folder:

- **Leave it where it is.** The browser needs it at every start. Your vault is not in it: that is in
  the storage of the browser.
- **Nobody else should be able to write there**, because whoever changes what is in it changes CTRL.
  In your own folder only you and the administrators of the computer can. If you want to put CTRL
  somewhere else, first [look who can write there](security.md#the-folder-of-the-extension).

Some seconds after each start Edge can remind you that an extension comes from a folder. Close that
message with its x. The button in it turns CTRL off.

## The first five minutes

The page says "One vault for all your accounts and keys". Press "Create my vault". There are three
steps.

**1. Choose a master password.** It opens the vault, and from now on it is the only one that you
have to remember. It needs at least 10 characters, and an easy one is refused. "Suggest one" makes
one of random syllables that is easy to type and hard to guess. Write it on paper until you know it
by heart. **Nobody can reset it for you**, and we cannot either: there is no account and no server
that knows it.

**2. Keep a second key** for the day on which you forget that password. One of the first two is
enough to go on, and all three are best:

- **Your phone.** Press "Add my phone" and scan the code. Apple Passwords, Google Password Manager
  or another one on the phone then keeps a key that is called `ctrl.alt`. The phone says "passkey" to
  it. Do not delete it there. Press "Try it now" and scan once more. It counts only after it has
  opened the vault once, so that you know it works. The phone has to be right next to the computer,
  with Bluetooth and internet on both. An iPhone needs iOS 18.4 or newer, with iCloud Keychain turned
  on. Nobody has seen this work with a real phone yet. If yours does not do it, take the paper.
- **Paper.** Press "Print it", or press "Show the code" and write it down. Keep the sheet where you
  keep your passport, not in the computer. Then tick "I have it on paper, or somewhere else outside
  this computer".
- **Windows Hello**, or Touch ID on a Mac. Then your face, your finger or your PIN opens CTRL on
  this computer, and you seldom type the master password.

**These keys open the vault. They do not hold your passwords**, not even the one on the phone. If
this computer breaks, and you have no [backup](#a-backup) and no [second computer](#several-computers),
everything in the vault is gone. So make a backup as soon as something is in there.

**3. Bring your passwords.** See [below](#bring-your-passwords). Or press "Skip this for now": from
now on CTRL saves every login that you use, so the vault fills up by itself.

**Then try it.** Go to a site where you have an account and sign in as usual. A small notice says
that CTRL has saved it. None comes for an account that you have just brought along, because that one
is in the vault already. Sign out, click into the field for the name, and CTRL offers that account.

## Every day

**Sign in.** Click into the field for the name or the password, and choose your account in the list
of CTRL. `Alt+Shift+L` fills in the page as well. Where a site wants a two-factor code, the list has
"Fill two-factor code", if CTRL knows how to make it: open the account in CTRL, press the
pencil on top, and put the setup key that the site gave you into "Two-factor setup key".

**A new account.** Click into the field for the new password and choose "Use a strong password". It
is in the vault before the page gets it. If the page closes before the account exists, the password
waits for 60 days under "New passwords without an account". Press "Keep" there if you have used it.

**Notices.** When CTRL has saved or changed something, the page shows it with "Undo". It saves a new
login once that has worked. Before another password takes the place of the saved one, it asks, and
"Update" puts that into the entry. It does so without a question only where the site wanted the old
password as well. The one that was there before stays under "Earlier passwords". A new password
about which you did not answer waits in the entry, and there you say which one works. "Never for
this site" ends the questions and the saving on one site, except for a password that CTRL made.
Settings, Browser lists those sites, and one press on a site takes that back.

**The small window.** Press the icon of CTRL beside the address, or `Alt+Shift+K`. On top are your
accounts for this page. Press one, and CTRL fills it in. The buttons beside it copy the name or the
password. Below is what needs you soon and what you used last, and the search looks through
everything. The lock closes the vault, and the two arrows open the whole CTRL.

**The whole CTRL.** "Today" begins with the next date and says what to do next. The search on top is
ready with `Ctrl+K`. "Add" takes an account, a key, a service, a note or a list of codes: paste what
you have, and CTRL reads it.

**Accounts that you forgot.** When you are signed in on a site for which CTRL has no account yet,
that one stands on Today under "Found while browsing". Press "Keep" if it is yours. No site shows a
password, so sign in there once more, or bring it from your browser.

**Dates.** Whatever ends on a day, such as a domain, an insurance or a passport, goes in with "Add"
as a "Service". CTRL reminds you 30, 14, 7, 3 and 1 days before, and on the day. It can do that only
while the browser runs. For the other days Settings, Data has a file for your calendar.

**Health.** It shows passwords that are leaked, weak or used twice. Open one and press "Change it on
the site": CTRL opens the page for that, fills in the old password, offers a new one and saves it
when the site has taken it. "Check for leaks" asks [Have I Been Pwned](https://haveibeenpwned.com).
It sends five characters of a scrambled password and never the password. From then on CTRL looks by
itself, until you turn that off in Settings, Alerts.

**Activity.** It says which password, code or key was used, when and on which site, by you or by an
AI. That list stays on this one computer, encrypted.

**It locks by itself** when nobody has used the computer for 30 minutes, when the computer locks,
and when you close the last window of the browser. It clears a copied password from the clipboard
after 45 seconds. Settings, Security has other times. While it is locked CTRL still notices a login,
seals it and saves it when you unlock. If the entry has another password, it asks there which one
works.

**Let CTRL fill in a password instead of copying it**, where you can. Windows can keep a history of
what you copy, and CTRL cannot take anything out of that.

**Deleted by mistake?** An entry that you delete stays in the trash for 30 days. "Delete now" takes
it off every synced device. Only one that changed the same entry later, without internet, brings it
back, because CTRL throws away no newer work.

CTRL is black, or silver if you like that more, with a light in the colour of ice, white or lime.
Settings, Look has both.

## Bring your passwords

Open the page of CTRL and press "Import" in the menu on the left. Choose where your passwords are
now, and it shows the steps for Edge, Chrome, iCloud on Windows, iPhone, Mac and Firefox. For
Bitwarden, 1Password, LastPass, Proton Pass, Dashlane, NordPass, KeePass and RoboForm choose "Another
manager": make an export there, without a password on that file, and bring it here.

**That export holds every password as plain text.** Save it on this computer, not in a folder that a
cloud such as OneDrive copies, and send it to nobody. Delete it as soon as CTRL has it.

"Import" also takes `.env` files, the table that AWS gives with a new key, the bookmarks of a browser,
and an Excel or CSV table of your own whose first line says title, website, username and password.

Drop several files at once if you like. Before anything is saved CTRL says what is new, what it
completes and what it leaves out.

- The same account from several files becomes one entry. If the passwords differ, CTRL keeps both
  and asks you under "Do next" which one works.
- An account from "Found while browsing" that has no name yet takes the name and the password from
  the file.
- Two servers of one company stay two entries. So does an entry that has an address of another site
  and does not know the password, because a password goes to every address of its account.
- What has no field of its own, such as PINs, backup codes, cards and app names, goes to the notes.
  What cannot come along, such as passkeys and attached files, is listed.

**Delete the exported file afterwards.** CTRL offers to do it. If you do it yourself, empty the
Recycle Bin as well. The place where your passwords were still has them too. Leave them there until
you trust CTRL, and then delete them there: what is in two places can be taken from either.

## A backup

Settings, Data, "Encrypted backup", "Download" gives you one file, such as `ctrl-2026-12-30.ctrl`.
It is encrypted, so it may lie on a USB stick or in a cloud. Do not leave it only on this computer:
it is for the day on which this one breaks. Make a new one now and then, because it holds what was in
the vault on that day.

**It opens only with a phone or a code on paper that you already had on that day.** The master
password does not open it. So make a new backup after each new code and each new phone. After that
the old sheet and the older backups can go. The day of a backup is in its name, and Settings,
Security says since when you have your code and your phone. If somebody else may have both, make a
[new key for the vault](#a-new-key-for-the-vault).

**To bring it back** on a new computer, install CTRL there, choose "Restore from a backup file", take
the file, use the phone or the code, and choose a new master password.

That button is on the first page of CTRL, and this page comes only while the browser has no vault. To
look into a backup beside your vault, install CTRL in another browser, such as Chrome if you use
Edge. To put it in the place of your vault, first make a new backup and try out the old one in
another browser. Then press "Erase" in Settings, Data, and the first page comes.

**If sync was on when you made it**, and the token in it still works, CTRL goes on with that sync.
What your other devices have saved since comes along, what you deleted since goes again, and all of
them take over the new master password. If you want to look into an old backup, or to get back
something that you deleted, take the tick away from "Sync with my other devices" before you open it.
Then it opens alone, and nothing changes anywhere else. A backup from before a [new key for the
vault](#a-new-key-for-the-vault) opens alone in any case.

If you use [several computers](#several-computers), each has a full copy, and so does GitHub. That
helps when one breaks. It is no backup: what you delete for good on one goes from all of them.

## Several computers

CTRL can keep one encrypted file in a private repository at [GitHub](https://github.com) that
belongs to you, and all your computers read and write that one. An account there costs nothing. What
you saved is unreadable there. GitHub sees how large the file is, when it changes, when your master
password, your code and a new key for the vault were made, and in which app the key on your phone is
and since when.

**Turn it on**, on the computer that has your vault. Settings, Sync leads you through it, and both
links there open GitHub with the right things filled in:

1. Create an empty private repository, for example `ctrl-vault`.
2. Create a token, which is a key for that repository only. Under "Repository access" choose "Only
   select repositories", and then that one.
3. Paste the name of the repository, such as `ana/ctrl-vault`, and the token into CTRL and press
   "Turn on sync".

**The token ends after a year.** CTRL reminds you before, as with any other key. Open the entry "CTRL
sync token", press "Renew it" and then "Open". GitHub shows the form for a new one, filled in already:
choose your repository there again, as in step 2, and make the token. CTRL notices it and goes on with
it. If the old one has ended meanwhile, Settings, Sync has the same link and a field for the new one.
Your other computers then ask for it there too: copy it from that entry.

**Add a computer.** Press "Show setup code" on the first one. Install CTRL on the other one, choose
"I already use CTRL on another device", paste the code and type the same master password. Windows
Hello is for one computer only, so turn it on there as well.

You can send the code to yourself, because only your master password opens it. Delete that message
afterwards: whoever finds it can try passwords on it for as long as they like, and an old code still
opens with the master password that it was made with.

If the other computer already has a vault of its own, first save what is in that one: in Settings,
Data an "Encrypted backup", and then "For another password manager". Press "Erase" there, add the
computer as above, and bring the second file along with "Import".

Each change goes to GitHub after some seconds. The other computers look for it when you unlock CTRL
there, then twice an hour, and when you press "Sync now". When two of them change the password of
the same account, the newer one counts, and the other one stays in the entry.

**If you lose a computer**, make a [new key for the vault](#a-new-key-for-the-vault) on another one.
After that what is on the lost one opens nothing that you save from then on. If you cannot do it at
once, delete the token at GitHub now: the address in the entry "CTRL sync token" leads to it.

What the lost one holds already stays encrypted. But it hears of nothing any more, so your old master
password still opens the vault on it, and so does the PIN of Windows if Windows Hello was on for
CTRL. If somebody may know one of them, change the passwords of your accounts too.

If you change your name at GitHub, turn sync off and on again with the new name, on each device.

**To end it**, press "Turn off" in Settings, Sync on each computer. Then delete the token and the
repository at GitHub, because both stay there until you do.

## Phone

There is a version for the phone. It reads, searches, copies and changes everything in your vault,
also without internet. It is a web app, so it cannot fill in passwords in other apps or notice
logins.

It needs an address of its own on the internet, with HTTPS, and there is none from us. So this part
is for somebody who has put up a website before:

1. Take `ctrl-web-<version>.zip` from [Releases](../../../releases/latest) and put what is in it on
   any host for static files, at the top of a name where nothing else is, such as
   `vault.example.com`.
2. Let the host send this header, so that no other page can show the app inside itself:

   ```
   Content-Security-Policy: frame-ancestors 'none'
   ```

3. In CTRL on the computer turn on [sync](#several-computers), write that address into Settings,
   Sync, "Phone app address", press "Save" and show that it is you. Then press "Show setup code". The
   phone can scan it.

**Whoever can change the files on that host can change the app**, and a changed one can read your
vault. So keep it with somebody you trust.

The app locks when you have left it for five minutes, unless you chose "No time limit" there.

On an iPhone open the address in Safari, choose Share, then "Add to Home Screen", and set it up from
there. The app and Safari keep separate storage, and Safari forgets a site after a week without a
visit.

## A new version

A browser updates only what comes from a store, and CTRL does not look for new versions either. To
hear of them, open the page of CTRL at GitHub, press "Watch", then "Custom", and tick "Releases".
GitHub then sends you an email. That takes an account there, which costs nothing.

1. Make [a backup](#a-backup). You should not need it, but it is quickly made.
2. Download the new file from [Releases](../../../releases/latest).
3. Extract it into the same folder as before. On Windows write that folder as the place again, such as
   `C:\Users\Ana\CTRL`, and choose to replace the files there. On a Mac call the new folder `CTRL`,
   move it to the place of the old one and choose "Replace".
4. Open CTRL. It notices the new files, starts anew by itself and asks for your master password.
   Settings, About says which version it is.

Your vault stays as it is. **Never press "Remove" for this**: that deletes the vault.

## Remove

Removing CTRL from the browser deletes its vault there at once, and nobody can bring it back. So
first take what is in it with you, in Settings, Data:

- "Encrypted backup", if you want to come back to CTRL. Keep the key on your phone or the code on
  paper for as long as you keep that file, because nothing else opens it.
- "For another password manager", if you go on with another one. It is a CSV file with your logins,
  keys, two-factor setup keys and notes as plain text. Look in the other one that everything has
  arrived, and then delete the file. Earlier passwords, projects, favourites and the trash are not in
  it, and codes to give away have "Save as a table" on their own page. What still waits under "New
  passwords without an account" is not in it either, so press "Keep" there first.

If you turned off another password manager for CTRL, or the switch of Edge, turn it on again.
Otherwise nothing saves your passwords any more.

Then open `edge://extensions` or `chrome://extensions`, press "Remove" beside CTRL, and delete the
folder.

What stays elsewhere until you delete it:

- the repository and the token at GitHub, if you used sync
- your backups
- the key `ctrl.alt` in the password manager of your phone, which you need for those backups
- the passkey "CTRL vault", if you used Windows Hello or Touch ID
- the program for AIs, if you put it there: `pnpm agents --remove`, in the folder with the source
  code, takes it away

"Erase this device" in Settings, Data deletes the vault just the same, and leaves CTRL installed.

## If you forget the master password

Three things open the vault besides it. The setup offers all of them, and later they are in
Settings, Security.

| Key | Where it is | Helps when |
| --- | --- | --- |
| Your phone | In Apple Passwords, Google Password Manager, 1Password or a security key, as `ctrl.alt` | You forgot the password, here or on a new computer |
| Paper | On the sheet that CTRL prints, with the minute in which its code was made, or in the password manager on your phone | The same, without any device |
| Windows Hello or Touch ID | On this computer only | You do not want to type the password every day. It also lets you choose a new one, but it is gone with this computer |

Each opens the vault alone, and none replaces another. A new master password leaves them as they
are. Only the newest code on paper opens the vault of today. Settings, Security says when that was
made, and so does the sheet. A [backup](#a-backup) from before that code needs the older sheet.

**On the day itself** open the page of CTRL and press "Forgot the master password". Choose "My phone"
or "Code on paper", and then a new master password. If no phone has a key, only the field for the code
is there. If Windows Hello still opens CTRL, you need neither: go to Settings, Security, press
"Change" beside "Master password", and then "Use Windows Hello instead".

**On a new computer** install CTRL and choose "Restore from a backup file". That is the newest backup
you downloaded. If you sync, it can also be the file at GitHub: sign in there, open your repository,
press `vault.ctrl` and then the button "Download raw file". Do not choose "I already use CTRL on
another device", because that asks for the master password.

The phone has to be right next to the computer, with Bluetooth and internet on both. They can be in
different networks. A phone that is far away stays at "Connecting": take the code on paper then, and
add the phone later. Or add it on another computer that it is next to, such as a laptop, and sync
brings the key to all of them.

**Another computer of yours** that is locked still wants the old password. There press "Forgot the
master password", then "I changed it on another device", and give it a new setup code from Settings,
Sync. What only that one had saved stays. It takes only a code for the repository that it already
syncs with.

**If you lose the phone or the sheet**, take its key away before somebody finds it: in Settings,
Security press "Remove" beside that phone, or "Make a new one" beside "Recovery code". Then make a
new backup and delete the older ones, because the lost key still opens those. If somebody may have
one of them already, make a new key for the whole vault, as below.

**If you lose the password, the phone and the paper**, only a computer on which Windows Hello or
Touch ID is on for CTRL still opens the vault. Open it there, and at once choose a new master password
and make a new code. Without such a computer nobody can open the vault any more.

## A new key for the vault

A new master password or a new code on paper changes only what opens your vault from now on. An old
backup still opens with what opened it on its day. Whoever opens it finds the key of the vault itself
in there, and as long as that stays the same, it reads your newer copies too.

So this is for the day on which somebody may have an old backup, or a computer with your vault on it,
together with your old password, your old sheet or your phone. Everything that you saved stays as it
is.

1. If somebody may know your master password, change that first. The vault keeps the one that you
   type in step 4.
2. In Settings, Security press "Make a new key" beside "New key for the vault".
3. If you sync, the window leads you to GitHub. There you delete every token that you made for CTRL,
   and make a new one, as under [Several computers](#several-computers). Paste that one into the
   window.
4. Type your master password and press "Make a new key". CTRL asks GitHub whether an old token still
   works, and changes nothing as long as one does. When one still gets to a repository where your
   vault was synced before, it asks whether that one is yours.
5. Then a page says "Your vault has a new key". The old sheet, the key on your phone and Windows
   Hello do not open the vault any more, so set up again what you want to keep. Press "Save a backup"
   there too, and throw away the old sheet and all older backups.

**Your other computers** then stop syncing and say so. On each of them press "Connect this device
again" in Settings, Sync, give it a setup code from the first one and type the master password. What
only that one had saved comes along. Until then it goes on alone, with the old key.

**What somebody has read stays read.** What is in an old backup stays open to whoever has it and its
key. So change the passwords of your most important accounts as well.

## When something does not work

| What you see | What helps |
| --- | --- |
| CTRL is turned off | On the page of the extensions turn on "Developer mode", and then CTRL |
| CTRL is gone from the page of the extensions | Its folder is not where it was. Put it back and start the browser anew. Or press "Load unpacked" and choose the folder where it is now, or one that you have downloaded again. Your vault is still there, as long as nobody pressed "Remove" |
| No list comes under a field | Click into the field once more, or press `Alt+Shift+L`. Unlock CTRL. If you closed the list with its x, it stays away from that site for ten minutes. Reload a page that was open before you installed CTRL |
| Two or three lists lie on top of each other | See [Beside other password managers](#beside-other-password-managers) |
| You press a line of the list, it goes dark and nothing happens | It had just come up under your mouse. CTRL waits half a second, sometimes a whole one, so that no page can lead your click there. Press once more |
| You choose a line with the arrow keys and Enter, and nothing happens | Do it once more, and CTRL asks you in its own window. Or press the line with the mouse. After you were in another window or tab, dragged something in the page or changed the size of its window, CTRL cannot tell whether those keys are for the list or for something else in the page. Where a page puts the cursor into the field by itself, they are for the page until you click into the field or go there with Tab |
| CTRL opens a window of its own and asks before it fills in or saves something | It saw no hand on the mouse or the keys, as when a program drives the browser or when you work on this computer from far away. If that was you, say yes there. If not, say no |
| A login was not saved | CTRL saves it once it has worked. Look in Settings, Browser whether "New logins and keys" says "Save automatically", and whether the site is under "Never for these sites" there. You can always put it in with "Add" |
| The phone stays at "Connecting" | It has to be right next to the computer, with Bluetooth and internet on both |
| Windows Hello does not come | Type the master password. In Settings, Security you can turn it off and on again |
| "GitHub rejected the sync token." | If you made a [new key for the vault](#a-new-key-for-the-vault) on another computer, press "Connect this device again" in Settings, Sync. If not, the token has ended: press "Open the token page" there, make a new one as under [Several computers](#several-computers), and put it into "New token". Do that on each of your computers, with the same token |
| "This vault got a new key on another device." | If that was you, press "Connect this device again" in Settings, Sync and give it a new setup code from the other one. If not, delete the token at GitHub at once and make a [new key for the vault](#a-new-key-for-the-vault) here |
| "An old token still works, so nothing has changed." | In the list of your tokens at GitHub delete each one that you made for CTRL, except the new one. Then press the button again |
| "Is that repository yours?" | An old token still gets to a repository where your vault was synced before. If you know it, delete that token at GitHub, press "It is mine" and try again. If you do not, press "It is not mine", and CTRL goes on without it |
| "Did you delete every old token?" | Your vault lists more old tokens, or more repositories where it was synced before, than CTRL can ask GitHub about. Nobody has that many, so somebody with an old copy may have written them there. Press "Open your tokens", delete each one that you made for CTRL, except the new one, and then press "All are deleted" |
| "GitHub did not say whether an old token still works" | Wait a few minutes and press the button again. If that does not help, tick the line that ends in "is not mine. Forget it", and turn on sync with a new repository after that. CTRL then does not ask whether an old token still gets to that one, so delete all of them at GitHub yourself |
| "This is not a CTRL vault file." in Settings, Sync, or when you make a new key | Something else was written over the file. Delete `vault.ctrl` in your repository at GitHub, then press "Sync now" or make the new key once more: CTRL puts the vault of this computer there again. If that was not you, somebody else has a token of yours, so make a [new key for the vault](#a-new-key-for-the-vault) |
| "This vault was made by a newer version of CTRL." | Another of your devices has a newer CTRL, so bring this one up to date too. If none has, somebody wrote over the file: do as in the line above |
| "This repository is public. Use a private one." | Make it private at GitHub. Until then CTRL sends nothing there |
| `Alt+Shift+L` does nothing | Another extension may have those keys. Settings, Browser, "Shortcuts" shows yours and leads to the place where you choose them |
| CTRL still has the old version | Look that the new files are in the folder that the browser uses. The page of the extensions shows it under "Details". Then open CTRL once more |

## Report a problem

First look whether somebody else has written about it in the [issues](../../../issues). If not, press
"New issue" there and then "Something does not work". That takes an account at GitHub, which costs
nothing. Say:

- what you did, what happened, and what should have happened
- the version of CTRL, from Settings, About
- your browser and its version, and Windows or Mac
- the address of the page, if it is about one and everybody may know it

**Never put in a password, a key, a recovery code, a setup code, a backup or an export**, and no
picture that shows one. A picture of CTRL also shows where you have accounts, and under which names.
So cover them first. Everybody can read an issue. Nobody who helps you needs any of that, and
whoever asks you for it wants your accounts.

If the problem could let somebody at the passwords of others, do not write an issue.
[SECURITY.md](../SECURITY.md) says how to tell us in private.

## Beside other password managers

Edge, Chrome, iCloud Passwords and others each have a list for the same field, one on top of the
other. Where CTRL has something for a field, only its own comes. Close it with the small x, and in
that tab the others have their turn on that site: for ten minutes, or until you ask for CTRL again
with its shortcut, by choosing an account in it or by unlocking it. The list of the browser itself,
with the passkeys in it, then comes with your next press. Without a mouse, close the one of CTRL
with Escape and open that one with the down arrow. With a finger both still come at once.

To never see the others again, turn them off in Settings, Browser, "Other password managers":

| Whose list | What to do there |
| --- | --- |
| Another extension | Press "Look for them", then turn it off. It keeps what you saved in it, and you can turn it on again. For the most common ones CTRL says how to end only the list |
| Edge | Press "Open its settings" and turn off "Autofill passwords and passkeys" |
| Chrome | CTRL knows no switch for it. It waits while the list of CTRL is there |

What is only in the other one is then no longer filled in, so [import it](#bring-your-passwords)
first. The first time, the browser asks whether CTRL may manage your extensions. CTRL gives that
right back when you press "Done" or leave the page.

If "Add password" is grey in Edge, an extension keeps the browser from saving passwords. iCloud
Passwords does that while "Turn Off Edge AutoFill" is on in its settings, and CTRL while "Browser
asks to save passwords too" is off, on the same page. Where both want to decide it, the browser
listens to the one that was installed or updated last, as it finds them when it starts. CTRL tells
you when that is another one.

## API keys

CTRL knows the keys of over 30 issuers by their shape. On the pages of its maker it saves a new one
as soon as the page shows it or you copy it. Anywhere else it asks first. It reads from the page
when the key expires, and asks you when the page does not say. For GitHub, GitLab, Cloudflare,
OpenAI, Anthropic and Hugging Face it can ask the company itself, which gets nothing but its own
key. Settings, Alerts turns that off.

When a key is about to end, press "Renew it" and then "Open". That leads to the page of its issuer.
The key that you make there goes into the same entry with its new date, the old one stays in the history, and CTRL
shows where the old one was used, if you wrote that down. If you make a new key without telling
CTRL, it offers to replace the one that is running out.

## Projects

A project has a page with everything that it runs on: its accounts, its place on each platform, such
as one project in Supabase or one repository, its keys, and which account signs in to which. So two
projects can share an account, and two accounts at the same platform are not mixed up.

Nobody has to put that together by hand:

- **While you work.** Open one of your projects in Supabase, GitHub, Netlify, Vercel, Cloudflare,
  Firebase, Expo, RevenueCat, App Store Connect or another platform. It appears under Projects,
  together with others that have the same name, and one press makes a project of them. The small
  window says which project a page belongs to, or puts it into one.
- **From your folders.** "Find in my folders" reads the settings in the folders of your code: the
  repository, the names and the keys in `.env` files and what the platforms leave there. It does that
  in its own page. Nothing is sent, and nothing is kept before you say so.
- **From an AI.** "Let an AI find out" has a text for Claude Code or Cursor. The AI looks through
  your folders and tells CTRL, and you see every line in a window of CTRL first.

Or add accounts, keys and addresses yourself. A link changes nothing about an account, and no AI
gets a right from it. When an AI runs a command, CTRL offers the key of the project in that folder
first and warns about one of another project.

## Codes to give away

Apple makes at least 500 offer codes at once, and neither Apple nor Google says who got a code or
which one was used. CTRL keeps that record, for these and for any other list of codes, such as
vouchers.

1. Download the codes. App Store Connect: your app, In-App Purchases or Subscriptions, the product,
   the name of the offer under Offer Codes, Download. Promo codes for the app itself are on another
   page, Promo Codes, and only give the app for free.
2. Choose "Add", then "Codes", and drop the file or paste the list. CSV, text, Excel, ZIP and GZ
   work. Names and states written next to the codes come along, and CTRL says what it did not keep.
   A list you bring again adds only what is new.
3. Type who it is for and press Enter. The message with the link is already copied, and a phone can
   scan the QR code from the screen. A list of names gives one code to each.

What expires first goes out first. Before CTRL gives a code, it looks at what your other devices
gave. Two devices without internet can still pick the same code. Then CTRL says who the two people
are and offers another code for the second one.

CTRL warns before codes expire or run out, and says how many will be left over at the current pace.
For a website that hands out codes itself, give it a hundred at once or mark its list as given. When
an offer goes on after its date, the pencil on top gives all codes the new one. When somebody writes that a
code does not work, paste it into the search: CTRL shows who got it and when.

## AIs

**An AI that drives your browser**, such as the extension of Claude, gets no names and no passwords
from the list. CTRL asks you in a window of its own, and a yes takes Windows Hello or the master
password. After that yes the AI could read the password in the page until the page moves on. So say
yes only where you would trust it with that account. Mark an entry as "Never for AIs", and they do
not learn that it exists.

**An AI on your computer**, such as Claude Code, Claude Desktop or Cursor, can ask CTRL. It can look
up which accounts and keys you have, what a project runs on, what expires and what needs a better
password. It can have CTRL sign in for it, run a command with one of your keys, or take a new key
out of a file into the vault. CTRL asks you first, in a window of its own, and a yes is good for
once, for an hour or until CTRL locks. CTRL puts no secret into an answer unless you turn that on as
well, and it takes your key out of what a command writes. But the command itself can do anything with
that key, so say yes only to one that you understand.

This works only on Windows, is off until you turn it on, and for now it needs the source code of
CTRL and two programs for programmers:

1. Install [Node](https://nodejs.org), 22.12 or newer. Then press the Windows key, write `cmd` and
   press Enter. A black window opens. In there install pnpm:

   ```sh
   npm install -g pnpm@10
   ```

2. Take "Source code (zip)" of your version from [Releases](../../../releases/latest), and extract
   it into a folder that can stay. Open the folder that has `package.json` in it, write `cmd` where
   its path stands on top, and press Enter. Then run these, yourself and not through an AI. The
   second one makes a folder `.ctrl` in your own folder with a small program in it, tells Edge and
   Chrome where that is, and gives you the command `ctrl`.

   ```sh
   pnpm install --frozen-lockfile
   pnpm agents
   ```

3. In CTRL open Settings, AIs, and turn on "Let them ask CTRL".
4. Press "Add" beside each AI that shall have CTRL. The page lists those that are here: Claude Code,
   Claude Desktop, Cursor, Codex, Gemini CLI and VS Code. "Remove" takes CTRL out again. For any
   other AI the page has a text that you paste to it, and it adds or removes CTRL itself.
5. Start a new session of that AI. Claude Desktop and Cursor have to be closed and started again
   first. Then ask it something, such as "What does this project run on, and with which accounts?"

The buttons are commands as well:

```sh
ctrl ais
ctrl add cursor
ctrl remove cursor
```

The first one says which AIs are here and which of them have CTRL. In the other two `all` can stand in
the place of `cursor`.

You also get a command for your own terminal. It starts a program with a key from CTRL in a
variable, where a file with keys would be needed otherwise:

```sh
ctrl run OPENAI_API_KEY="OpenAI" -- pnpm dev
```

The name is the one in CTRL. `AWS_ACCESS_KEY_ID="AWS#id"` gives the ID that belongs to a key. CTRL
asks for the number that the terminal shows. In PowerShell a word with `&` in it needs both kinds of
quotes, or it ends there: `'"https://example.com/?a=1&b=2"'`.

After an update of CTRL do step 2 again with the new source code. `pnpm agents --remove` takes
everything away again, and what still runs ends by itself. Only an AI that has put CTRL in by itself
has to take it out by itself.

What an AI can learn and what it never can is in [security.md](security.md#ais-on-this-computer).
