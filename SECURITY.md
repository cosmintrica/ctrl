# Security

## Report a problem in private

If you found something that could let somebody at the passwords, keys or accounts of others, please
do not open a public issue. Press [Report a vulnerability](../../security/advisories/new) instead:
it is on the page of this project under "Security", and it takes an account at GitHub. Only you and
whoever looks after CTRL can read it.

It helps to say:

- the version of CTRL, from Settings, About, and your browser with its version
- what somebody has to control for it, such as a page, a frame, an extension, a program on the
  computer or the sync repository
- what they get
- the steps, or a small page that shows it, with invented accounts and keys

**Never send a real password, key, recovery code, setup code, backup or export**, not even in
private. No report needs one. If one got into your report by mistake, change it at its site.

Please try things out only with your own vault and on your own pages, and give us time to repair it
before you write about it in public. This is a small project: nobody is on call, and there are no
rewards. Say whether you want to be named when it is repaired.

## Which version gets repairs

Only the newest one, from [Releases](../../releases/latest). CTRL does not look for new versions by
itself as long as it is in no store. The [guide](docs/guide.md#a-new-version) says how to hear of
one.

## What counts

Whatever breaks a promise of [docs/security.md](docs/security.md) or [PRIVACY.md](PRIVACY.md). For
example:

- a page gets a login of another site, or one that nobody chose
- a program or an AI gets a password, a key or a name without a yes in the window of CTRL
- something of the vault can be read without the master password or a second key
- a request leaves the computer that is not described there

What CTRL cannot protect at all is written down in
[docs/security.md](docs/security.md#what-it-cannot-protect), such as a computer that is already
infected. A new way around one of those limits is still worth a report, and so is a sentence there
that is wrong.

## Who has checked it

Only AI so far, in several rounds, and no person from outside. What they found and could not repair
is in the same list.
