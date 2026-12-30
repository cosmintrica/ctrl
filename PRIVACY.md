# Privacy policy of CTRL

30 December 2026

CTRL is an extension for the browser, and a web app for the phone, that keeps logins, API keys,
codes and notes in an encrypted vault. This page says what CTRL handles, where that is, and who else
gets any of it.

## In short

- What you save stays on your own devices, encrypted. There is no account and no server of ours.
- Nothing goes to whoever makes CTRL: no statistics, no error reports, no list of the pages you
  visit.
- Nothing is sold, and nothing is used for ads.
- A few things go to others, for a reason that stands below. For each of them there is a switch, or
  a button that you need not press.

## What CTRL handles, and what for

**What you save.** User names, e-mail addresses, passwords, two-factor secrets, API keys, codes,
notes and dates. Also what you bring in from another password manager, which can include payment
cards. That is what CTRL is there for.

**The pages that you open.** CTRL looks in every page for login forms, for fields that want a new
password and for new API keys, so that it can fill in, save or offer something. When you copy text in
a page, it looks whether that is an API key. It keeps only what belongs to a login or a key: the
address and the title of the site, its icon, the user name, the password or the key.

**Where your accounts and keys are used.** CTRL notes when and on which site one of them was filled
in, copied or used, and on which sites you are signed in, so that you can look it up later. It also
notes on which of your sites an AI or another program worked. Apart from your projects, see below,
it notes no other page.

**Your projects.** On the page of a project at a platform such as GitHub or Supabase, CTRL notes the
address and the title of that page and which account is signed in there, to show you what a project
runs on.

**Private windows.** CTRL is there only if you allow that in the settings of the browser. It then does
not note on which sites you are signed in, or your projects. What you save or use in such a window it
keeps as in any other, and the log says there too on which of your sites an AI worked.

**Clicks and typing.** CTRL watches how the mouse moves and how keys are pressed, to tell a person
from a program that controls the browser, and a press that is meant for CTRL from one for something
else in the page. It keeps none of that.

**The clipboard.** After you copy a password with CTRL, it empties the clipboard when the time that
you chose is over. To know whether your password is still in there, it reads the clipboard at that
moment and compares. It keeps nothing of it. The web app cannot look: at your next tap after that
time it empties the clipboard, whatever is in there. If the clipboard history of Windows is on,
Windows keeps a copied password there, and CTRL cannot take it out.

**Files and folders.** Only those that you choose: the export of another password manager, a list of
codes, or the folder with your projects, in which it looks for the names of services and for keys.
Once you let AIs on your computer ask CTRL, its small program there also reads three other things:
the settings of those AIs, to show which of them have CTRL and to add it or take it out, a file that
such an AI names, to take a new key out of it, and the small file `.git` in the folder where the AI
works, which says what repository that is a copy of. The key is saved only after your yes.

**Other extensions.** Only when you press "Look for them" in the settings: the list of what is
installed, to find other password managers. It is not kept.

## Where it is, and how it is protected

All of it is in the storage of your browser, on your device. The vault and the log of what was used
are encrypted with AES-256-GCM. The key for that comes from your master password (Argon2id) and from a
random secret on your device. While the vault is open, its key is in the memory of the browser.

Not encrypted are your settings, that random secret, the state of the sync, a public list of hacked
sites, and the days on which something expires, without names. CTRL needs those days to remind you
while the vault is locked. Whoever sees the file of the vault, on your device, in a backup or at
GitHub, also sees how large it is, when it changed, when the master password, the code on paper and
a new key for the vault were made, and in which app the key on your phone is and since when. Nothing
of what you saved is among that.

## What leaves your device, and to whom

| What | To whom | When |
| --- | --- | --- |
| The vault, as one encrypted file | GitHub, into a private repository of your own | Only after you turn on sync |
| The first five characters of the hash of a password, never the password | Have I Been Pwned | From the first time that you press "Check for leaks" or turn on "Watch for leaks", until you turn that off: for a new password soon after it was saved, and for all of them once a month |
| An API key | The company that made it, and no other: GitHub, GitLab, Cloudflare, OpenAI, Anthropic or Hugging Face | When the key is new and then once a week, to ask whether it still works and when it expires. This is on from the start. "Ask issuers when keys expire" in the settings turns it off, on each device by itself |
| The sync tokens that this vault has had | GitHub, which made them | When you make a new key for the vault, to ask whether one of them still works. Also when sync is off by then |
| A login | The site that it belongs to | When you fill it in, or let CTRL do that when the page opens |
| What you allow an AI on your computer: names, sites, user names and dates of your entries, and what a command wrote. A password or a key itself only if you turn that on as well | The program that asked, and so the company behind it. Every AI on that computer, where you tick that | Only after you let AIs ask CTRL, and say yes in its window: for once, for an hour or until CTRL locks |
| A backup or an export | Wherever you put that file | When you press the button |

The list of hacked sites also comes from Have I Been Pwned, which CTRL asks once a day as long as it
watches for leaks. That request has nothing of yours in it.
As with every request on the internet, these companies see your IP address. What they do with what
they get is in their own policies: [GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement),
[Have I Been Pwned](https://haveibeenpwned.com/Privacy), [GitLab](https://about.gitlab.com/privacy/),
[Cloudflare](https://www.cloudflare.com/privacypolicy/), [OpenAI](https://openai.com/policies/privacy-policy/),
[Anthropic](https://www.anthropic.com/legal/privacy), [Hugging Face](https://huggingface.co/privacy).

CTRL asks no other address. The list of those that it may ask is in its package, and the browser holds
its pages and its worker to that. Only the web app also gets its own files, from the host where you
put it.

## How long it stays, and how you delete it

- An entry that you delete is in the trash for 30 days. You can also empty the trash at once.
- The log of what was used forgets after 180 days, and what programs did after one year. You can
  clear it at any time. It stays on that one device, and is in no backup and in no sync.
- "Erase this device" in the settings removes the vault, the log and everything else that you saved
  from that browser. Only your settings stay. Removing CTRL removes those too.
- What you synced is in your own repository on GitHub, encrypted, and so are its older versions,
  with what you have deleted since. Delete that repository to get rid of all of it. For 90 days
  GitHub can still bring it back, from the settings of your account there.

Because nothing reaches us, there is nothing of yours that we could show you, correct or delete.

## The rules of the Chrome Web Store

The use of information received from Google APIs will adhere to the Chrome Web Store User Data Policy,
including the Limited Use requirements. CTRL uses what it handles only for what this page and its page
in the store describe. It sells nothing of it, hands it to nobody else than named above, does not use
it for ads or to find out whether somebody gets credit, and no person reads it.

## If this changes

The new text is here before a version of CTRL that needs it comes out, with the day at the top. The
older ones stay in the history of this file.

## Questions

Ask in the [issues](../../issues) of this project, and never put a password or a key in there. When CTRL is in
the Chrome Web Store, its page there has an e-mail address as well.
