# Architecture

```
src/core        no browser APIs besides WebCrypto: vault, merge, import, issuers, sites, projects
src/extension   service worker, page script, popup and full page
src/ui          React screens shared by the extension and the web app
src/web         the web app around the same engine
src/agent       the program between AIs on this computer and the extension
scripts         build, icons, local server, setting up that program
tests           unit tests, and browser tests with stand-in websites
```

## One engine

`core/engine.ts` owns the vault. In the extension it lives in the service
worker, and pages of the extension call it through messages. In the web app it
runs in the page. The screens cannot tell the difference: `ui/client.ts` gives
them the same methods and a `Snapshot` without secrets. A secret leaves the
engine only when a screen asks for one entry.

The service worker can stop at any moment. Nothing important lives in its
variables: the encrypted vault is in `chrome.storage.local`, the open key and
what happened in each tab are in `chrome.storage.session`, which is memory only.

After new files were put into its folder, the browser keeps running the old
worker, even when it starts again. Every build has a stamp, made of its files and not of the
time (see [A build](#a-build)). A screen that finds a
worker with another stamp restarts the extension and comes back (`fresh.ts`), and
at the start of the browser the worker compares itself with its file. A restart
locks the vault and changes nothing in it. The worker waits a little before it does
that: a page that the browser brings back at its start is then there first, restarts
the extension itself and comes back. A page that was opening in the very moment of a
restart loses the extension and would stay empty, so the new worker opens it once more.

## How a login is noticed

1. The page script reads the form (`forms.ts`): which field is the name, which
   the password, and whether it is a login, sign-up, change or name-only step.
2. On submit, Enter or a click on its button it reports an attempt. The worker
   holds it in memory for that tab.
3. The attempt becomes an entry only when the form stays gone, on this page or
   the next one. The form coming back, an error message, typing the password
   again or leaving through "Forgot password" ends it as failed.
4. `planCapture` compares it with the vault: new, updated, used or nothing.

From the outside a wrong password can look like a right one. The form goes away when a site lets
somebody in, and also when the site thinks for a while, locks the account, or when somebody closes
the page or goes on as a guest. So what somebody typed at a login never takes the place of a saved
password by itself: `commit` asks first, and only what adds something is saved at once. Behind the
lock nobody can be asked, so the password joins the history of its entry.

No page says whose new password it wants. That can be the one of the account, and also a PIN, or
one for a database, a link or a backup. So it takes the place of the saved one by itself only when
the form asked for the old one too and got exactly what is saved (`isNext`). It must not look like
a PIN, and neither its label nor the title above it may speak of something else (`isForOther`).
What a script wrote into the field for the old one does not count, or a page could try passwords
until CTRL says "Updated". In every other case CTRL asks, also after a reset by e-mail. A form for
a new account asks for its name as well, and there can be one with that name already, so it asks
like a login. Behind the lock the old password is sealed along with the new one, and the same rule
decides at the unlock.

Whoever tries again hears no more of the password before (`forgetAsked`). Else the question would
still be there when the right one has worked, and a yes would save the wrong one. A question about
a new password stays (`alone`), because nobody else has that one. Only the next one from the same
tab ends it, when the site had not taken the first. And when nobody answers, the password joins the
history of its entry, or waits with those that CTRL made (`letGo`). A PIN does not, because then
CTRL would ask which of the two works.

A login that asks for a PIN or a code word next to the password stays a login (`more` in
`forms.ts`). Only the person knows the second secret, so CTRL puts the cursor there and keeps
nothing of it. A field for a single letter (`isBox`) is no password field.

What a page sends is written down in turn (`arrives` in `background.ts`), and the next page
waits for that before it hears whether a login is on its way (`tabNow`). A worker that was
asleep gets both messages in the same moment, and without that the login was lost.

A script on the page can fill and submit a form too. So the page script knows
which fields a person typed in or CTRL filled, and anything else changes the
vault only after a question.

A program that drives the browser is noticed too, see below. What it enters is
also only a question.

One login brings one notice. `commit` in `background.ts` saves, and the toast in the page has
Undo. What CTRL finds out a moment later, such as that the password is on a list of leaked ones,
goes into that same toast (`tellThere`). Windows shows only what comes up without a login, and
when a program with a mark comes to an account for the first time.

Keys follow a shorter path (`signals.ts`): a full key visible or copied where its
issuer makes them (`isMakers` in `vault.ts`) is saved. Anywhere else, such as in
documentation or on a page that somebody wrote at GitHub, CTRL asks first. Some keys
look the same whoever made them, such as those of a company's own GitLab. There the
address decides, and such a key is never sent to the public service.

## Beside other lists

The browser and extensions such as iCloud Passwords have a list for the same field. Nobody has
written down when it comes. What is here was measured with version 159 of Edge and Chrome, and with
iCloud Passwords 3.4.1.

1. The browser decides about its own list right after a press or an arrow key, and draws it above
   every page. No script can close it, or open it again. But a field that nobody can write in gets
   none. So when a press brings the cursor, CTRL makes the field read only (`hold` in `forms.ts`),
   and takes that back before the next picture, before the next key and when the mouse is up,
   because a page can call off whatever waits. Not earlier: such a field counts as filled in, and
   many pages look at the form when the cursor leaves another one. CTRL does that only where its own
   list is about to come (`comes` in `content.ts`). The worker says so with the answer to `hello`,
   and the page asks again when something in the vault has changed or when it comes to the front. It
   asks as well where a password has no form yet (`later` in `forms.ts`), because many pages keep
   their fields read only themselves until somebody comes there. With a finger CTRL leaves the field
   alone, because the keyboard of the screen has to come up. While the list is open, the arrows are
   only for that.
   Once somebody has chosen a login for such a page, CTRL brings the cursor to each of these fields
   itself (`wake` in `content.ts`), so that the page opens them, and reads the form again. What
   stays read only then gets nothing. A field for passwords that has something in it already, such
   as a key, only shows that. Nothing opens for the switch "Fill when the page opens", because there
   nobody has chosen.
2. iCloud Passwords passes over such a field too. It opens its list all the same where somebody
   comes with Tab. `others.ts` keeps in mind what comes in front of the page, and looks at that
   before each picture: something beside the field and not around it, with a page of another
   extension in it. It hears that something has scrolled, because then it closes its list itself.
   Whatever does not listen is closed, at most twelve times. For a field in a frame that list comes
   in the page around it, out of sight, so there the word goes out for a while.
3. As long as iCloud Passwords believes that its list is there, it keeps Enter and the arrows from
   the page. It opened one for a form that CTRL had just filled in. So `type` in `forms.ts` holds a
   field while it gets the cursor, and a name once more in the moment when that one looks again.
4. The x sends `aside`. The worker keeps it with the tab for that site and ten minutes: no list,
   nothing held, and nothing filled in by itself. `turn` in `others.ts` tells the others that the
   cursor has come.
5. What comes to the front of a page, such as the sign of another extension in a field, brings a
   screen along that nobody sees (`::backdrop`), above all that was there before. Then the browser
   says that something can lie over the list or the notice, and no press on that counts
   (`watch.ts`). So `overlay.ts` brings it to the front again, at most eight times. `robots.ts`
   keeps that from everybody else, because others would answer by coming to the front once more.
   CTRL has no such screen, so it covers nobody. For a login in a frame that is not enough: while
   the page around has something of its own in front, no press on the list in the frame counts.

`tests/browser/others.mjs` runs beside a small extension that behaves like that
(`tests/browser/other`), and asks the browser how often it has shown its own list.

Whoever wants to end the others for good does that in Settings (`ui/beside.tsx`). Nothing of it
runs in a page.

- `core/managers.ts` knows the others by their ids in the stores of Chrome and Edge, else by the
  name that the browser shows. How one ends only its list was looked up in its own help, source or
  forum in December 2026. For the others CTRL leads to their settings and promises nothing.
- `chrome.management` is an optional permission. The page asks for it in the press itself, has it
  while the list is open, and gives it back on every way out. After ten minutes the worker does that
  in any case. The browser asks once. After that it gives the permission again without a question.
- That question stays when CTRL locks, and even without its page, and a page can end without a word.
  So the page holds a lock of the browser (`navigator.locks`) from the press until the list is gone.
  The worker looks for it when the permission comes and whenever it starts. Where nobody holds it,
  the permission goes back.
- A page that has touched `chrome.management` before it had the permission keeps the small one
  without `getAll`, also afterwards. So nothing touches it earlier.
- `chrome.privacy` decides whether the browser asks to save a password, and nothing about its list.
  When another extension decides that, there is another password manager. Once logins were imported
  as well, Today says one time that it can go (`toldOthers`).

`tests/browser/managers.mjs` answers the browser's own question through `answer.ps1`, because no
protocol can. So most of it runs only on Windows.

## Who is signed in

A page with a way to sign out belongs to an account. `signedInAs` in `signals.ts` looks for its
name, and no name is better than the name of somebody else. So it goes from the way out up to the
menu around it and no further (`nextTo`), and otherwise only to the form on the page of the own
account (`inOwnForm`). How much it believes depends on the place (`Sure`). In a menu that a click
at the edge of the page has opened (`atEdge`), an address counts when it stands at the top
(`isOnTop`), alone in its line, and is the only one. On the button that opened the menu it counts
alone as well, and whatever that button shows, an address, letters or a name, has to fit what
stands in the menu (`fits`). The way out itself needs no more than the address. A menu that stands
there all the time, or the one of the whole site with its first page in it (`isOfSite`), has to
say "Signed in as" or the like. A word counts only where the page says what it is (`@ana`, "Signed
in as ana"). Where the menu speaks of what can be done with somebody or with another computer
(`RUNS`), nothing counts.

- What it finds is the word of a stranger. `accountName` in `core/names.ts` lets nothing through
  but one mail address or one word. The page script asks it, and the worker asks it again.
- It takes the functions of the browser from their prototypes. A form with a field called
  `parentElement` would answer with that field.
- A page can be made to be slow. So every look ends after 30 ms with all of its steps (`look`),
  except for what the browser itself needs to know where things are, and a text is cut
  before anything else is done with it (`cut`).
- Many sites say who it is only in a menu. So until the name is known the page script looks twice
  more after each click of a person, and then no more (`lookAgain`). It remembers what was clicked
  and which ways out could be seen then (`waysBefore`): one that is new stands in what the click
  opened, and what was clicked stands outside of that.
- `noteSeen` in `vault.ts` keeps it as a proposal (`found`). `openFound` says what of that is
  news: a site that the vault does not have, or the name for an entry that somebody kept before
  it was known (`isNameless`, `kept`). Only `keepFound`, which is a button, writes it down, and
  only the name that the person saw next to it.
- `tests/browser/names.mjs` attacks all of this. It also has a page that would hear if anything
  of the page or its console were touched.

## The second key

`ui/device.ts` talks to passkeys, `ui/keys.tsx` has the screens, and `core/crypto.ts` the locks.

A passkey with the PRF extension answers a question with a secret, always the same one. For
Windows Hello the lock (`device`) is on that device only. For a phone it is in the header of the
vault (`spares`, by the id of the passkey), so it goes wherever the vault goes.

- The passkey belongs to `ctrl.alt`, not to the id of the extension. A browser lets an
  extension take any domain that its host permissions cover, and this one can never be a
  website. It must stay as it is: a phone finds the key only by that name.
- The question (`spareSalt`) is made from the id of the vault, so a backup file is enough to ask.
- 1Password and Chrome hash the question once more when it comes over a QR code. So CTRL asks
  in both forms at once and keeps a lock for each answer. Whichever way the phone counts on the
  day it is needed, one of its answers fits one of the locks.
- Edge's own password manager makes keys that open nothing later. So every key has to open
  the vault once before CTRL says that it is ready.
- Two devices can add and remove keys at the same time. The later change of one key wins, and
  a removed one stays as a mark without locks.
- A phone that is far away and a person who says no look the same to a page: the browser says only
  that it was not allowed. So the setup says what a phone needs before the scan (`Reach` in
  `keys.tsx`), and after one that failed it says both.
- A question of the browser goes away when CTRL locks, and when somebody goes back, leaves the
  page or closes the dialog (`stopAsking`). It would stay for minutes, and a yes to it would
  still count. Each one takes its signal before CTRL waits for anything, so it is also not
  asked any more when CTRL was still getting it ready.
- The popup of the toolbar asks for Windows Hello or Touch ID by itself. A browser closes it when
  somebody goes back to the page, or for a dialog of its own (Edge has one about extensions from a
  folder, some seconds after a start), and not when the system puts a question above it. On a
  system where the question closes it all the same, that happens at once and no answer comes back.
  `gate.tsx` notices a popup that was gone within three seconds, and for a while the next ones ask
  in a window (`popup.html?window&device`).
- From the moment Windows Hello is on it proves as much as the master password. So turning it
  on takes a proof as well: the password, or in the setup the code that was just made. Turning it
  off takes the typed password, because it may be the only key that somebody still has.

The recovery code is on the page only while the setup or the settings show it. `.paper` in
`styles.css` is the sheet for the printer: nothing else of the page is printed with it. CTRL
keeps no copy, so only the person knows whether they have it. What they say is `paper` in the
header, and it counts for that one code. Without it and without a phone, Today reminds them. The
sheet, the file and the settings all show the minute in which the code was made, so somebody
with two sheets knows which one still opens the vault.

A lock takes the code off the page, and the tick is all that stays. Every opening of the vault
has a mark of its own (`opened`, in the memory of the browser together with the key). A tab that
the browser put to sleep hears nothing of a lock. It sees the other mark when it wakes, and
starts anew without the code and without any dialog that was open.

A password that was changed with a second key leaves another device behind if that one is
locked: it knows only the old password, and the token for the sync is inside its vault. A new
setup code opens it (`join`). What only that device had is merged in, and the password of the
shared file counts from then on. The code has to be for the repository that the device already
syncs with. An old device or an old backup has the key of the vault too, and with it anybody
could make a setup code for a repository of their own. For another one the password has to open
the lock of this device as well, and somebody has to say yes to its name.

The whole vault can get another key (`renew` in `engine.ts`). What GitHub has to answer comes
before anything changes, and outside of the queue (`takeOver`), so that a lock never waits for it.
Every token that the vault has had must be refused, for the repository of now and for those that
the sync has left (`mustBeGone`, `before` in `SyncConfig`). When there are more of them than anybody
has had, only the person can say that they are gone (`allGone`), because asking would never end. What
is in the shared file goes back there as it was, still behind the old key, which shows that the new
token can write and that nobody else wrote meanwhile. Then one turn of the queue does the rest
without the network. The logins that were sealed while CTRL was locked go in first, because the key
that opens them ends here as well.
`exchange` then writes the vault, the log and all that hangs on the key in one step, after it has
opened both once and compared them.

The header says when the vault got its key (`keyAt`), and the vault remembers the former ones
(`former`). So a device tells three files apart (`openShared`). Its own key opens it: they merge as
always. A former key does: that is from before, or from somebody who still has that key, so nothing
in it counts and today's vault goes over it. No key does: another device made a new one, and only a
setup code brings this one back (`comeBack`), with everything that was saved only here. Where to sync
is never taken from behind a former key (`contentOf`). When the vault in there knows today's key as a
former one too, two devices took each other's new key. Then it counts like a key that nobody here
knows, and a person says which one stays.

No device follows the sync to another repository because of what is in the shared file (`movedFrom`).
Whoever has an old copy can write there as long as the token works, and any time next to it. So the
merge decides first which sync counts, and what comes out is looked at.

The browser's own password manager cannot keep the master password. It offers nothing on pages
of an extension, and it is the first place where a program that steals passwords looks.

## Programs that drive the browser

1. `robots.ts` runs in the page. `driver` looks for the marks of a program, and
   `Hand` follows how the mouse and the keys move. `hand.ts` starts it before the page
   itself, so that no script of the page comes first, and the page script takes it over.
   That one reports a mark when it comes and when it goes, and says with every click and
   every login whether a hand can have done it. None of this opens anything: it only
   decides when CTRL asks first. `overlay.ts` asks it too, whether somebody can have meant
   a press on the list or on a notice: it knows since when the mouse is there and whether
   somebody goes on pressing. `watch.ts` tells since when that was in sight and in
   its place. It asks the browser for every picture that it paints: a page can hide or move
   something between two answers, and it can keep a timer from its turn. No page hears what
   somebody presses in one of its frames. So a list asks all pages of its tab, up to ten times in a
   second and once more for each choice (`follow` and `pick` in `content.ts`, `stood` in
   `background.ts`, `tells` in `Hand`). The worker keeps what each of them said, because one can be
   gone when it matters, and a page that goes says it once more (`left`). It also makes the pause
   between two questions, because a page can call off every timer that is set in it. The pages
   around a list also say since when the frame that leads to it stands still, which `watch.ts` looks
   after. A page can also bring a frame in the very press and take it away in it, and then no page
   heard of that. But whenever something moves in a page, the browser says when somebody last
   pressed a button or a key in it or in a frame of the same process, also in one that is gone. So
   `felt.ts` moves a spot that nobody can see: as long as the next keys are for the list, in that
   list and in the pages of its site around it, and when somebody chooses with them, for a moment in
   every other one where the mouse was or a finger can have been (`feels` in `Hand`). It comes
   only with a list (`listed`), because no page is to see it where CTRL has nothing to show. In the
   page of the list it lies behind what that shows, because some pages draw their form anew with
   everything that comes in. A press of which no page has heard takes the keys from the list, and so
   does a silence of the browser before a key (`pick`). It also takes a field that somebody leaves
   after writing in it for a key (`changes`). Of another window or tab, and of another page in
   this one, nobody can say what somebody pressed there. So `Hand` says when somebody leaves the
   page and when they come back (`leave`, `returned`), and the worker looks once whether another
   program or CTRL itself is in front meanwhile (`away`). After anything else the keys choose
   nothing until somebody goes to the field again, or CTRL asks (`strayed` in `content.ts`).
   Somebody who works on this computer from a phone lets go of every key at once, like a program.
   `afar` knows them by their rhythm. What somebody presses in the list or in a notice also comes
   from `Hand`, before the page hears of it (`Drawn`), and so does every key (`first`). When a
   page writes itself anew, the browser forgets who listens there, so `Hand` and the page script
   begin again, and the list and the notice listen anew each time that they come up. The page may
   listen before them from then on, so `did` never says yes there and CTRL asks in its own window.
   What the browser says of a field lies above all that. `Hand` hears when that comes for the
   first time (`wrong`), but not of a field in a shadow root or in a frame. So for a list in the
   page that holds all the others `alone` in `overlay.ts` takes its place again and again from the
   start, and anywhere else from that first time on, because the browser can bring it back, also
   for a field that is right or gone whenever CTRL looks. The browser scrolls to whatever takes
   that place. In a page that moves nothing, because it covers all of it. In a frame it stands in
   the middle of the list, and while somebody scrolls or has the mouse elsewhere, it waits until
   the browser speaks again. So it does in any page where nobody has done anything for twenty
   seconds, because all this is work for the browser.
2. The worker remembers the mark for ten minutes per tab, because a page that has
   just opened shows none yet. Tabs of one group count together.
3. A login that such a tab wants becomes a question (`asks.ts`). It opens
   `popup.html?ask` in a window of its own, drawn by `ui/ask.tsx`. Like every small window of
   CTRL it opens in the middle of the browser (`ui/window.ts`). A yes needs a proof, which
   `engine.prove` compares with the open vault key.
4. `core/agents.ts` holds the rules without any browser: what a yes covers, how
   long, and which step comes next. One yes goes from the name to the password and
   the code, each once, on that site only. For the code it also knows the document, or the
   page that led to it.
5. `signIn` in `content.ts` fills in after a yes. It remembers where the form led when the
   worker said yes (`wayOf` in `forms.ts`, with the browser's own rules for buttons and
   methods), and compares before it presses and again in the `submit` event.
6. Notices in such a tab are all the same, with one button, "Open CTRL" (`showPlain` in
   `background.ts`). It shows before CTRL looks into the vault, so that not even the time
   says anything. A question waits for a day. When CTRL locks, whatever was typed is
   sealed with who typed it.
7. Where only the signs of a hand are missing ("unknown"), it can still be a person. What only
   adds something is then saved as if they had typed it, and the log keeps the doubt. A stored
   password never makes room (`replaces` in `commit`) without an answer in CTRL's own window.

Questions and permissions are in `chrome.storage.session`. The browser tests play
a person with `tests/browser/hand.mjs`: without it, CTRL takes them for a program. Each of
them ends with the list of errors that the browser itself keeps about CTRL, and it has to be empty.

## AIs on this computer

```
Claude Code, Claude Desktop, Cursor          a person at a terminal
   | MCP over stdin and stdout                  | ctrl run KEY="Name" -- program
ctrl-agent.mjs          one per AI           ctrl-agent.mjs run
   | a pipe of Windows, new name and key every time
ctrl-agent.mjs host     one, started by the browser. Runs the commands of AIs
   | native messaging
the service worker      vault, questions, activity log
```

`pnpm agents` puts one file into `%USERPROFILE%\.ctrl` and tells Edge and Chrome
about it (`scripts/native-host.mjs`). The same file is all three programs, and
`scripts/command.mjs` puts the command `ctrl` where terminals find it. Every part of
the way does as little as it can, and all decisions are in the extension:

1. `extension/bridge.ts` follows the setting `bridge`, which is the time when it was
   turned on. It starts the program, answers what comes in, and tries again when it
   ended by itself. `core/wire.ts` has the messages.
2. `agent/host.ts` writes `bridge.json` and lets in whoever proves that it knows the
   key (`agent/pipe.ts`). It holds 20 connections that have not done so yet, and the
   oldest goes when another one comes, so nobody can keep the others out by saying nothing.
   One browser has the way in at a time, the one where it was turned on last. The other
   finds out from the file, says "moved" and stops. In one browser the last start counts,
   because the program before it can still be busy with ending its commands. It also stops
   when its own file is gone, which is what `pnpm agents --remove` does.
3. `agent/server.ts` tells an AI which tools there are, in the older form of MCP with a
   greeting and in the one of July 2026 without. `agent/line.ts` connects for the first
   call, and again after the browser or the extension started anew.
4. A tool in `bridge.ts` asks `asks.allows` first. That finds a permission or opens the
   window and waits. An AI gives up on a tool after a while, so the wait ends before
   that, and the same call goes on waiting for the same question. A yes that comes in
   between is a permission by then. A no is kept as well (`noes`), and the same call hears
   it once. A call that is called off takes its own question with it, unless another one
   waits for the same. The window closes only after `asks.leave` agreed. That takes its turn
   with new questions, or one could come just as the window goes and nobody would see it. A
   call that joins one which waits already brings back a window that somebody closed. A press on
   the notice of a page leads the open window to the question about that page (its hash), except
   while somebody is in it. The others wait behind the one that it shows.
5. `core/tools.ts` puts the answer together. It copies every field by name, so a field
   that is added to an entry later stays inside until somebody decides otherwise.
6. For `sign_in`, `asks.signsIn` asks about the entries that fit. Then `extension/signin.ts`
   opens the page in a tab of its own, holds what that tab may still take, and watches.
   The page script does the rest, as after a yes for a tab. It also leaves a function that
   says what the page shows, and `outcomeOf` in `core/agents.ts` makes the answer of that.
7. `projects` and `link_projects` are in `core/links.ts`. The first one says what a project
   runs on, the one in the folder of that AI if it names none. `agent/folder.ts` knows
   which repository a second copy (a Git worktree) belongs to, because its folder has a name
   that says nothing. The second one turns what an AI says into offers (`offersFor`). The
   window shows each with a tick and the accounts that it can be, and `draftsOf` keeps
   only what the person left there.
8. For `run_with_key` the host first reads the command (`core/commands.ts`), finds its file
   and keeps both (`agent/run.ts`). The extension asks about them, and after a yes it sends
   only the number of the call and the values of the variables. So a key never travels with
   a command, and the host starts what it kept or nothing. It hides the keys in the output
   and sends it to the extension, which writes the row and answers the AI. A result that
   nobody waited for is kept for half an hour, for the same call, and says that it is old.
   The row is written before the key leaves. When Windows could not start the command,
   `addUse` puts it right.
9. For `save_key` the host takes the key out of the file (`agent/file.ts`) and passes it on
   with the whole path. What does not look clear counts as not found: half a value would
   be saved as a key that does not work. It says so to the extension, which looks at the lock,
   the silence and the date first. Else the AI could tell from the order of the answers what
   is in the file. `core/newkey.ts` has what must be right about a key before a person is
   asked, and how it gets into an entry. Whatever is wrong with a value in a file, the
   sentence is the same (`sayNotFound`).
   The question does not end with the call: `longer` goes on, saves the key after a yes and
   keeps the answer for ten minutes, for the same call. The same key twice goes one after
   the other, so the second question knows how the first one ended.
10. `show_secret` is off. `bridge.json` says whether it is on, because `agent/server.ts`
   shows the tool only then, also in an AI that runs already. That is only for the list of
   tools: `bridge.ts` and `engine.reveal` look at the setting themselves each time. It is
   turned on with a proof (`engine.allowShowing`), and `setSettings` leaves it out.
11. `agent/terminal.ts` is `ctrl run`. It asks over the same way, but gets the keys itself
    and starts the program in its own terminal, so that it can stay and be typed into.
12. The buttons in Settings and `ctrl add` put CTRL into the settings of an AI
    (`agent/apps.ts`). The extension only says which AI, and whether. Where the file is and
    what goes into it is decided by the program. `agent/entry.ts` changes one entry in JSON or
    TOML and leaves every other sign as it was, with comments and all. What it cannot read
    clearly it does not touch, and neither an entry called `ctrl` that is not its own. Claude
    Code writes its file all the time, so there `claude mcp add` does it. The file is
    replaced in one step, after a last look whether somebody else changed it meanwhile.

A locked vault, a closed browser and a missing program are answers, too: they say what
the person has to do. `tests/browser/bridge.mjs`, `uses.mjs`, `commands.mjs` and `keep.mjs`
play AIs against the real program, and search everything that they got for secrets at the
end.

## The activity log

`core/activity.ts` has the rules without a browser: which entry an event belongs
to (`place`), which rows are one (`addUse`), what is dropped (`tidyUses`) and how a
row reads (`sayUse`). `engine.note` writes it. The engine itself notes what it does,
in the same step as the change, so a password never goes out without its row.

The log is a store value of its own (`log`). It has nothing to do with sync: a
row causes no upload and no new `rev`. While CTRL is locked, `note` seals rows to
the public key (`uses`), and unlocking brings them in and tells of accounts where a
program came for the first time (`met`).

Rows are kept in piles (`PILES`), each with a limit of its own. Which pile a row belongs
to depends on who can make such rows without the person: a page, a program that looks
around, or nobody.

Who it was comes from the page script and the worker together (`whose`). A mark that
shows a program at work, or no hand on the keys, makes it the program's. A hand on
the keys makes it the person's, even in a tab that an AI uses.

## Leaks

- `engine.look` checks passwords by the start of their hash and keeps the answer in
  the entry (`breached`). It writes only when zero becomes more or the other way
  round, because the number grows all the time and every change is synced.
- `core/breaches.ts` reads the public list of hacked sites and compares it with the
  addresses in the vault. The list is not part of the vault: every device has its own.
- Whether a hacked site matters depends on how old the password is. In use before
  that day, it is a problem ("exposed"). First seen by CTRL after it, only the person
  knows: that is a question on Health and on the entry, never an alarm. `madeAfter`
  is the answer. CTRL also sets it when it made the password, or when a page asked
  for a new one.
- `engine.watchLeaks` runs after every change, at the unlock and every half hour, and
  mostly finds nothing to do. After a look that failed it waits for ten minutes.

## Changing a password

CTRL cannot do that in place of a site, so it leads there. `openToChange` in `background.ts` opens
`/.well-known/change-password`, from where many sites lead on to the right page. On a site that
does not (`leaves`) it goes to the address of the entry and says so. In a form for changing a
password `fill` in `content.ts` puts in the old one, goes to the new field and offers a strong
one. That one is in the vault before the page gets it, and in the entry when the site took it.

## Renewing a key

Renew it opens the issuer's page and remembers the entry for half an hour
(`renewing` in the session). A new key of the same maker then goes into that
entry (`planRenewal`) instead of becoming a new one. The old key joins the
history and its date goes away, because it says nothing about the new key. This
happens by itself only where keys for that entry are made (`isDesk`): strangers
write on other parts of GitHub, too. A key from the maker's other pages is saved
as a new one with a button to put it in the old entry, and a key from any other
site is a question. When nobody pressed Renew it but a key of the same
maker is refused, over or soon over (`outworn`), the notice offers to replace
that one. `replaceKey` brings along what was written about the new key.

Undo gives back only what the change itself changed (`undoItem`). What somebody wrote or
marked since then stays.

## Passwords CTRL made

A generated password is written to `made` in the vault before the page gets it.
It leaves that list when an entry holds it. Until then it waits on Today. A password
that a program typed waits there as well (`typed`) when nobody answered the question
about it. The list keeps 50 of the person and 20 of programs.

## Import

`formats.ts` turns each export file into drafts and lists what cannot come along.
`importers.ts` decides which drafts are the same account and completes entries
instead of adding them twice. An entry from Found while browsing that has no name yet is open for
the first login of its site that comes (`nameless`), and closed again once it has one.
Every format has a sample file in the tests.

## Projects

A project is an entry of the kind `project` with a list of what it uses (`uses`): an account
or a key of the vault, a place on a platform, or both. `core/projects.ts` makes the picture
from that: which account stands behind which place, and which one signs in to another
(`treeOf`). It is worked out each time and never saved. An account knows nothing of its
projects.

- `core/places.ts` turns an address into a place: every page of one project leads to the same
  address, and pages that are about no project lead to none. A page at GitHub is
  open to anybody, so being there says nothing; it has to be in the name of an account that
  the person has, or who is signed in there. The name comes from the address or from the title.
- `content.ts` sends "place" for the hosts in `core/platforms.ts` once a page was open for a
  moment. The worker takes the address from the browser. `engine` keeps what is in no
  project under `places` in the vault. A place that somebody refused stays there as refused.
- `ideasFrom` gathers places with names that are alike into one offer. "corner-bakery", "CornerBakery"
  and "cornerbakery.ro" are, "app" and "website" say nothing (`COMMON`).
- `core/folders.ts` reads folders that the person opened with the file picker of the browser
  (`ui/folders.tsx`). It knows no way to a file itself, so the tests give it folders made of
  objects. It opens only the files in `READERS`.

To add a platform, add its host to `core/platforms.ts` and a rule to `core/places.ts`. A test
says when only one of them knows it.

## The look

`ui/styles.css` begins with all colours, once for black and once for silver. The light is one
variable, `--lit`, and its form as ink on white. `ui/client.ts` sets `data-theme` and
`data-light` on the page from the settings. A surface is black glass (`.card`), what is
pressed is chrome (`--chrome`), and nothing else shines. `core/mark.ts` draws the logo from
the same three: black, silver and light. In pages and in the toolbar it is always ice, because
the page script does not know the settings.

## Codes to give away

A pool is one entry of the kind `codes` with up to 25,000 codes in it
(`core/codes.ts`). No shop says which single code was used, so that comes from a
person or a list.

`core/codelist.ts` reads lists nobody documented. It looks for the column or the
part of a line that behaves like a code, never takes dates, prices, words or
addresses for one, and brings the names, states and dates next to it. What it does
not keep it names. `core/sheet.ts` reads every sheet of an Excel file, and a sheet
called "Used" marks its codes as used. The link that all codes share is stored
once, with `{code}` in it.

Each time somebody gets a code is an event of its own, a `Gift`. Its time is also
its name. Taking it back, renaming the person or marking it as used changes one
field of that gift, and the later change wins. So the order in which devices are
merged does not matter, and nobody who has a code disappears. What a list tells
without a date gets the time `UNDATED`, the same on every device, so two devices
that read one list do not count two people.

A gift belongs to the code, wherever that is now. `joinPools` runs before every
save and after every merge: a code in two pools stays in the older one, and what
any other copy knows, even one in the trash, counts for the one that is left. A
list that is brought again therefore never makes a code free that somebody has.

Giving takes what expires first, at random among equal ones, after a look at what
the other devices gave. Two devices without a network can still pick the same code.
Then the pool says who the two are and offers the second one another code.

A `Snapshot` holds how many codes there are and who has some, not the codes. The
search therefore asks the engine for a code (`findCodes`).

## Logos

`core/brands.txt` lists sites, their addresses and names, one per line. `pnpm
logos` draws all of them into `ui/logos.avif`, one square each in the same order,
so a logo is a position in one picture. `ui/tile.ts` gives every icon the same
size and a ground it can be seen on. Only the company's own addresses get its
logo, so a look-alike site never does.

For other sites the worker takes the icon that the browser fetched for the page
and keeps it in the vault as a WebP of about 1 KB (`core/icons.ts`). It reaches
the phone with the next change: a picture alone causes no upload.

## Merge

Every entry is merged part by part: name, address, username, dates and so on
each keep the times of their edits. The side that has seen the other's last edit
wins, even if it removed something. When neither has, both changed that part on
their own, and as much as possible of both stays. The password goes by its own
date and the other one joins the history. Deleted entries leave a marker.

Two different names that two devices gave to one entry before they heard of each other are two
accounts (`twoAccounts` in `vault.ts`). The later one stays in the entry, with everything as its
device had it. The other one gets an entry of its own, whose id follows from the old one and the
name, so every device makes the same one. A device that has not heard of that goes on in the old
entry, and what it changed there goes to the entry of the name that it gave (`movedEntry`). So no
password comes to the name of the other account.

The shared file has a 2 in its header once an entry is or was closed to AIs
(`formatOf`). CTRL 2.2 drops the times of an edit it does not know, and would undo the
mark. With the 2 it says that the vault is from a newer version, and leaves the file
alone. Projects and places make it a 3 for the same reason: CTRL 2.3 would drop them. A key on
a phone makes it a 4, also after it was removed: CTRL 2.4 would drop the one or bring back the
other. The vault on the device and backups keep their 1, so an older CTRL opens them.

The result does not depend on the order, which a test with 300 random histories
checks. Sync reads the file, merges, and writes with the version it read. If
another device wrote in between, GitHub refuses and the round starts again.

## A build

`scripts/build.mjs` makes everything in `dist`, and a ZIP of the extension and of the web app. The same
sources give the same files on every computer, to the last byte, so anybody can check a download.

- The stamp is a hash of the finished files. It changes when one of them does, and else it stays the same.
  A comment alone changes nothing.
- A ZIP has the same time for every file and takes them in the order of their names (`scripts/zip.mjs`).
- `scripts/public.mjs` reads the finished build as a stranger would. It stops at sources or the way to them,
  comments, keys, the name or a folder of whoever builds it, something that was printed to try it, and what
  only tests have. Then there is no ZIP. Names that are nobody's business, such as those of your other
  projects, go into `names.local`, one to a line. Git leaves that file out, and nobody needs it to build.
- `scripts/licenses.mjs` writes a `licenses.txt` for each part, from what the bundler really took in. What
  packages have from others and do not say themselves is in `scripts/licenses`. A license that is missing, or
  one that nobody has thought about yet, stops the build.

`pnpm run store` makes a third ZIP out of the finished extension, for the Chrome Web Store: without the
`key`, because the store gives CTRL an id of its own, and with the name and the sentence from
`store/texts.md`.

`tests/build.test.mjs` builds in two folders at once and compares.
`.github/workflows/release.yml` does the same on Windows and Linux before it signs a release.

## Adding an issuer

Add one entry to `core/issuers.ts`: prefix pattern, where its keys are managed,
and optionally how to ask it for the expiry date. If it answers on a new host,
add the host to `connect-src` in the extension manifest and the web page. If other
servers hand out keys of the same shape, say so with `shared`: then CTRL asks about a
key by itself only when its entry has the address of the issuer (`asksItself`).

## Adding a logo

Add a line to `core/brands.txt` and run `pnpm logos`. The build stops when the
page script grows, because it runs in every page: never import the list there.

## Why it is like this

What stands above says how. These are reasons that no code shows.

- **The vault lives in the extension.** A web page can lose its storage, and any script on it could read the
  vault. No website can reach a page of an extension. The web app is for phones, whose browsers take none.
- **Sync goes through a private repository of your own.** That is no server to run or to trust, it costs
  nothing, and it keeps the older versions. The file is encrypted before it leaves.
- **Save first, undo later.** People click away what asks them each time. A login is saved only after it has
  worked, one notice says so, and it has Undo. What a script of the page entered is only a question.
- **Filling needs a click.** A page with a hidden form could collect whatever is filled in as it opens. So that
  is off until somebody turns it on.
- **Names are only proposed.** A first version read who is signed in from many places in a page, and most of the
  pages that were made to fool it did. Now many right names are lost. That is the better mistake.
- **CTRL links nothing to a project by itself**, and a link is no permission. A wrong one would be believed for
  years, and an AI that may link things could give itself the key of another project.
- **An account does not know its projects.** So nothing about it changes with them, and two devices that link it
  in different ways merge like any other edit.
- **A new key goes into the old entry.** So its name, its notes and the places where it is used stay.
- **A pool of codes is one entry.** So it syncs, locks and is backed up like everything else. The codes in it
  merge one by one, because two devices give them away at the same time. They protect nothing, so they stay out
  of the health score.
- **CTRL does not ask for the `debugger` permission.** It would show for sure whether something
  drives a tab. But it cannot be optional, and it would give a password manager power over the whole
  browser. The signs in a page have to do.
- **Programs reach CTRL through the browser and not through a port.** Every web page and every user of the
  computer can knock on a port. And a program that opens the vault itself would take the key out of the browser.
- **An AI can see a secret only after somebody turned that on.** Nothing that CTRL knows of needs it, but there
  will be something. A tool that is in the list gets used, so until then it is not there.
- **A new recovery code does not change the key of the vault.** Then every device would ask for the
  master password again. So the old code still opens old copies, and the screen says that. For the
  day on which that matters there is a new key for the whole vault, which does ask every device.
- **An old leak is a question and not an alarm.** An import does not say how old a password is, and
  nobody reads a warning that stands on every site that was ever hacked.
