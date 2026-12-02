# Check-In App — Admin Console Handbook

For the people who own and run Check-In App. This covers everything the admin console at
`/admin` can do, what each number actually means, the buttons that cannot be undone, and the
handful of things that still genuinely need a developer.

A formatted version of this handbook is published at
<https://claude.ai/code/artifact/c81c0641-2187-4cf8-bd8c-582e73151aed> — same content, easier
to read and to share with a new administrator.

Where the console has a sharp edge, this handbook says so rather than describing what was
intended. If something here doesn't match what you see on screen, trust the screen and tell a
developer the handbook is out of date.

---

## Quick reference

| If you need to… | Go to |
|---|---|
| Change your admin password | Settings → Admin access |
| Add another admin | Users → open them → Role → Platform Admin |
| Get data out | Settings → Export |
| Find a specific check-in | Activity → search by name, number or note text |
| Work out why someone got no text | SMS → find their number → read the status |
| See who a reminder run would text | Alerts → Preview Daily Reminders |
| Give someone free access | Users → set status ACTIVE, push the period end date out |
| Kill a leaked invite code | Communities → Rotate Code |
| Stop all outbound messages now | Railway → `MAINTENANCE_MODE=true` |

---

## 1. Getting in

The console lives at **`https://app.check-inapp.com/admin`**. Log in on the normal login
screen — the app sends you to `/admin` automatically when the account has the admin role.

| | |
|---|---|
| Username | `admin` |
| Password | Whatever you last set it to |

The login box says "mobile number", but it accepts a username too. Type `admin`.

**Changing your password.** Settings → Admin access → Change your password. It asks for
your current password, requires at least 12 characters, and refuses the old published
default. The change is permanent — deploys no longer touch it.

> **If you are upgrading from an older deploy, change the password now.**
> The server used to rewrite the admin password back to a hard-coded `Admin123!` on every
> restart, so it could not be changed and was readable by anyone with repository access.
> That reseeding is gone, but it does not retroactively change a password already set to
> the old default. If yours is still `Admin123!`, the console shows a red warning in
> Settings → Admin access until you change it. Treat the old password as public.

**First boot on a new database** takes the password from the `ADMIN_PASSWORD` environment
variable in Railway. If that is not set, a random password is generated and printed to the
deploy log **once** — that log line is the only place it ever appears.

**If you are locked out**, you need a Railway login, not the console: set `ADMIN_PASSWORD`
to the new password and `ADMIN_PASSWORD_RESET=true`, redeploy once, then delete
`ADMIN_PASSWORD_RESET`. Leaving it set would reset the password on every deploy — the
exact behaviour that was the problem in the first place.

**Adding a second admin.** Users → open the person → set Role to **Platform Admin** →
Save. They need a verified mobile number; the console refuses otherwise. They then appear
under Settings → Admin access, and disappear from the Users list, because admins are
filtered out of the user list and every statistic so they never skew the numbers.

Removing admin access is the **Remove** button next to their name in Settings → Admin
access. You cannot remove your own, and you cannot demote the built-in `admin` account —
it is the recovery account, so change its password instead.

**Admin accounts are invisible to the console.** They are filtered out of the user list,
the activity feed and every statistic. That is intentional, so your own account never
skews the numbers.

---

## 2. The numbers at the top

Five figures sit above the tabs on every screen.

| Figure | What it counts | Trust it? |
|---|---|---|
| **Total Users** | Every account except admins | Yes |
| **Active (7d)** | Users who checked in at least once in the last 7 days | Yes |
| **Check-ins** | Every check-in ever recorded, all users, all time | Yes |
| **Est. Revenue/mo** | Paying subscriptions at their real plan price, per month | Roughly |
| **Check-in Breakdown** | Green / Amber / Red counts over the last 30 days | Yes |

**Est. Revenue is an estimate, not accounting.** It used to multiply active subscriptions
by £2/month — a price retired long before the move to £24.99 — so every revenue figure on
the dashboard was wrong. It is now worked out from each subscription's actual plan
(£24.99 Individual, £49.99 Family, and the legacy Stripe plans at what they really bill),
shown per month with the annual figure and a per-plan breakdown on the Revenue tab.

It is still list price before store commission, tax, refunds and promotional pricing. For
real money, use RevenueCat, App Store Connect and Play Console.

"Active (7d)" measures *engagement*, not *paying*. A user on a free trial who checks in
daily counts as active. For paying customers, use the Revenue tab.

---

## 3. Users

Everyone who has ever registered, with their subscription, latest check-in and lifetime
check-in count. Tap a row to open the edit dialog.

**What you can change:** first and last name, email, mobile number, country, role,
whether their mobile counts as verified, and their whole subscription.

**Subscription status** — one of `TRIALING`, `ACTIVE`, `PAST_DUE`, `CANCELLED`, `EXPIRED`.

**Subscription plan** — `INDIVIDUAL` (£24.99/yr) or `FAMILY` (£49.99/yr, up to 5 users).
The legacy Stripe plans are labelled "legacy" in the dropdown and kept only so
pre-migration subscribers can still be edited. Do not put anyone new on them.

**Role** now includes **Platform Admin**. See §1 — it grants full access to everything in
this console, and the dialog warns you before you save.

You can also set the trial end date and the current period end date. Setting a trial end
date in the future is the normal way to give someone extended free access.

Notes and gotchas:

- **Mobile numbers must be unique.** Saving a number another account already has fails with
  "Another user already has that mobile number." Nothing is saved — fix the number and retry.
- **Marking mobile as verified skips the SMS code.** Useful when someone's phone cannot
  receive your texts, but it means the number has never actually been proven to be theirs.
- **If a user has no subscription record, editing one creates it.** This is how you grant
  access to someone who never started a trial.
- **Admin accounts cannot be edited** and return "Cannot edit an admin account."

**Deleting a user** now asks first. The trash icon opens a confirmation showing who is
about to be deleted, their number, and how many check-ins go with them. It used to delete
on the first tap with no undo, which was very easy to catch by accident while scrolling on
a phone.

It is still permanent once confirmed. If you want to keep the data, take an export from
Settings → Export before you delete.

---

## 4. Activity

A read-only feed of check-ins across the whole platform, each with the person's name,
mobile number, colour and note.

**Search** matches a name, a mobile number, or the text of the note itself, and ignores
capitalisation. **Filter** by colour and by date range. **Page** through the full history
50 at a time — the count above the list tells you where you are. **Export** downloads
exactly what your current filters show, as a CSV.

This used to be a fixed slice of the 100 most recent check-ins with no search, no filter
and no export, so anything historical meant asking a developer to query the database.

Remember what you are reading: these are private wellbeing notes. Open this tab only when
you have a reason to.

---

## 5. Orgs

Previously this tab was labelled **Groups**, the card inside said **Communities**, and what
it created was an **Organisation** — three names for one thing. It is now **Organisations**
throughout.

An **Organisation** is a customer: a company, charity or club that has bought Check-In for
its people. A **Community** is a group of people inside an organisation, and has its own
tab (§5a).

**To create one:** tap **Create**, give it a name and pick a type (Company, Charity, Club,
Other). It gets an invite code automatically.

**The invite code** is what members type in to join. Tap the copy icon to grab it and send
it to your customer.

**Per-organisation stats:** total members, members active in the last 7 days, and a
Green / Amber / Red split shown as `G/A/R`.

**To add a manager:** pick a user from the dropdown and tap the person-plus button.
Managers can see their organisation's dashboard and their members' check-ins.

The manager dropdown used to list only users with no organisation whose role was exactly
`INDIVIDUAL`, and said nothing when someone was missing — you simply could not find them.
It now offers any registered user who is not already a manager of that organisation and is
not a platform admin, marks anyone already attached to another organisation, and explains
itself when there is genuinely nobody to show.

Adding someone makes them an org manager and moves them into that organisation.

---

## 5a. Communities

A community is a group of people inside an organisation — a team, a site, a cohort. This
screen was fully built and its API worked, but nobody had added the tab button, so none of
it could be reached from the console. The tab is now there.

**To create one:** pick the parent organisation, name it, and choose a visibility mode.

**Visibility modes:**

| Mode | Who sees check-ins |
|---|---|
| **Open** | Every member sees every other member's check-ins |
| **Manager-Only** | Only managers see members' check-ins |

**Rotate Code** issues a new invite code. Use it the moment a code leaks — the old one
stops working immediately.

**Invite Manager** sends an SMS with a link to claim the manager role for that community.

**Members** lists everyone in the community and lets you remove them. Removing someone
takes them out of that community's feed only; their account, their own check-in history and
their other communities are untouched, and they can rejoin with the invite code.

**Active** switches the whole community off without deleting it.

---

## 6. SMS

Every text the platform has sent, newest first — the type, whether it worked, the
destination number, the message body, and the provider's message ID.

| Type | Sent when |
|---|---|
| `VERIFY` | Someone registers and needs to confirm their number |
| `INVITE` | Someone is invited to connect, join a family plan, or manage a community |
| `REMINDER` | The daily check-in nudge |
| `RED_ALERT` | Someone checked in as "Need support" |

Status is **Sent**, **Failed** or **Pending**. Failed messages show the provider's error
underneath — usually an invalid number or an out-of-credit account at The SMS Works.

Verification codes and temporary passwords are redacted to `[REDACTED]`, so you can confirm
a message went out without being able to read the secret.

This is your first stop whenever someone says "I never got the text". Find their number,
check the status. If it says Sent and they still have nothing, the problem is with their
network or handset, not with Check-In.

---

## 7. Alerts

Two things live here: the rules that decide when messages go out, and the wording of the
messages themselves.

### Notification rules

| Rule | What it does | What you can set |
|---|---|---|
| **Daily Reminder** | Nudges people to check in | Time of day (UK local) |
| **Missed Check-in Alert** | Warns connections that someone has gone quiet | Threshold in hours (1–168) |
| **Red Check-in Alert** | Fires immediately when someone checks in as Red | — |

Each rule has an on/off switch and a set of **channels**: *Text message* and *In app*. You
can turn either on or off, but **the console will not let you switch off the last one** —
a rule with no channel would fire silently and reach nobody, so the final checkbox refuses
to clear. That is deliberate, not a bug.

Times are **UK local time** and follow British Summer Time on their own. A reminder set to
09:00 arrives at 09:00 whatever the season, and needs no adjustment in March or October.
The console shows the current UK time and whether GMT or BST is in force underneath the
time field.

This used to be matched against UTC all year, so every reminder went out an hour late for
roughly seven months a year and had to be corrected by hand twice a year. Nothing about
your saved times needs changing — the same 09:00 now simply means 09:00.

### The two Run buttons

**Preview Daily Reminders** and **Preview Missed Check-in Alerts** show you what a live run
would do without sending anything: how many people would be messaged, who they are, which
channels would be used, and how many are being skipped and why.

The live send is a second, separate button inside that preview, labelled with the number of
messages it will send. It is disabled when the answer is zero.

Both of these previously fired immediately on a single tap with no dry run and no preview,
so the only way to find out how many texts a click would send was to click it. Live runs
still send real messages and cost real SMS credit — preview first, always.

### SMS message templates

The wording of each message, editable, with `{{placeholders}}` such as `{{userName}}` that
get filled in per person. Every template keeps its original text, so **Reset** restores the
default if an edit goes wrong.

Keep messages short. Long ones split into multiple SMS and cost more per send. Do not remove
a placeholder unless you mean to — `{{userName}}` removed means every recipient gets an
anonymous message.

---

## 8. Revenue

Trial users, paying users, estimated monthly revenue and a conversion-rate bar.

**Trialling** counts people on a free trial. It used to read 0 permanently: the dashboard
looked for subscriptions with status `TRIAL` while the app has only ever written
`TRIALING`, so the two strings never matched however many people were actually trialling.

**Estimated Monthly Revenue** is derived from each subscription's real plan rather than the
retired £2/month figure, and the annual total and a per-plan breakdown sit beneath it.

**Trial Conversion** is paying as a share of everyone currently paying or trialling — the
figure you actually want, and one that only became meaningful once the trial count worked.
Signup conversion (paying ÷ all registered users), which is what this bar used to show, is
noted underneath.

These are estimates at list price. For anything financial, use RevenueCat and the two store
consoles — they are the source of truth, not this tab.

---

## 9. Discounts

**This tab is marked Legacy and creating new codes is disabled.**

Discount codes are only ever applied and counted inside the Stripe checkout webhook. Web
purchasing has been retired — subscriptions are sold as in-app purchases through the App
Store and Play Store via RevenueCat, which never sees these codes. A code created here
would not reduce anyone's price, so the form that accepted one has been removed rather than
left to produce something inert.

Existing codes are still listed and can be deactivated or deleted, because a small number
of grandfathered Stripe subscribers still have live ones. Leave theirs alone.

**To run a real promotion:** use promotional offers in App Store Connect and promo codes in
Google Play Console. **To give one specific person free access:** set their trial end date
forward in the Users tab.

---

## 10. Settings

### Default theme

System, Light or Dark — what a brand-new user sees before choosing for themselves. System
follows their phone's setting and is the sensible default.

### Admin access

Who holds platform admin, changing your own password, and removing someone else's access.
See §1.

### Export

Download data as CSV, one file per dataset: users, check-ins, subscriptions, organisations,
communities, the SMS log and connections. There is also a **full backup** as a single JSON
file containing everything the wipe below would delete. Passwords are never included in
either.

Before this existed, nothing could be got out of the console at all — every extraction, from
a support question to a subject access request, needed a developer with a database client.

> These files contain names, phone numbers and private check-in notes, and they are not
> encrypted. Treat a downloaded export as the most sensitive file on your machine and delete
> it when you are done with it.

### Danger Zone — Clear All User Data

Deletes **every** user account except admins, and with them: all check-ins and care gestures,
all personal connections, all subscriptions and billing records, all notifications and
activity, and all invites and verification codes.

**It now requires a backup.** The button stays disabled until you have downloaded a full
backup from Export within the last hour, or explicitly ticked the box saying this is test
data not worth keeping. You must also still type `DELETE ALL`.

A backup is consumed by the wipe it authorises — it describes a database that no longer
exists, so it cannot also authorise the next one.

It exists for clearing test data before launch. On a live system with real customers there is
no legitimate reason to press it. If you ever think you need it, stop, take a backup, and
call a developer.

---

## 11. What runs on its own

A scheduler wakes up every 60 seconds and handles three jobs without anyone touching the
console (`server/scheduler.ts`).

**Daily reminders** fire on the hour, matching each user's chosen reminder time in UK local
time, adjusting for BST automatically. On the night the clocks go back, the hour that occurs
twice only fires once; on the night they go forward, a reminder set inside the missing hour
is skipped for that day.

**Missed check-in alerts** run once an hour, alerting connections when someone has been quiet
longer than the threshold.

**Entitlement reconciliation** runs hourly in batches of 40 users. It asks RevenueCat what is
really true for subscriptions the database believes are live, and expires the ones that are
not. It is deliberately one-directional — **it only ever takes access away, never grants it**.
This is what stops a dropped webhook leaving someone on premium forever. When a family payer
lapses, everyone they were sponsoring is expired with them and their family slots are freed.

### The emergency stop

Setting the environment variable **`MAINTENANCE_MODE=true`** in Railway halts the scheduler,
blocks all outbound SMS, and puts the API into maintenance mode.

This is your kill switch if something starts sending messages it should not. It needs a
Railway login, not the admin console — worth having those credentials somewhere you can reach
in a hurry.

---

## 12. What changed

Everything previously listed here as broken has been fixed. Recorded so you know what
behaviour changed under you.

| Was | Now |
|---|---|
| Admin password reset to a hard-coded constant on every restart | Set once, changed from the console, never touched by a deploy (§1) |
| No way to create a second admin | Platform Admin in the role dropdown, managed in Settings (§1) |
| User delete happened on the first tap, no undo | Confirmation showing who and what goes with them (§3) |
| Clear All User Data wiped with no backup or export | Requires a fresh backup, or an explicit "this is test data" (§10) |
| "Trial Users" permanently 0 (`TRIAL` vs `TRIALING`) | Counts correctly, and trial conversion works (§8) |
| Revenue calculated at £2 per subscription | Derived from each subscription's real plan (§2, §8) |
| Communities tab had no button and was unreachable | Its own tab, including member removal (§5a) |
| Discount codes accepted input and did nothing | Creation disabled, tab labelled Legacy (§9) |
| Scheduled times fixed to GMT, an hour late all summer | UK local time, BST handled automatically (§7, §11) |
| No data export anywhere | CSV per dataset plus a full JSON backup (§10) |
| Activity capped at 100, no search or export | Search, filter, page and export (§4) |
| Run buttons sent live SMS with no preview | Preview first, live send is a second decision (§7) |
| Manager dropdown filtered silently | Wider list, and it explains itself when empty (§5) |
| Groups / Communities / Organisation used interchangeably | One name per thing (§5, §5a) |

**One behaviour change worth flagging to your users:** daily reminders now arrive an hour
earlier during British Summer Time than they did before — that is, at the time people
actually asked for. Nobody needs to change their settings.

### Still genuinely needs a developer

- Restoring from a backup file. Taking one is self-service; loading one back is not.
- Store-level promotions, which are configured in App Store Connect and Play Console.
- Anything requiring a Railway login: `MAINTENANCE_MODE`, admin lockout recovery.

---

## 13. Common tasks

**Give someone free access.** Users → find them → set subscription status to `ACTIVE` and the
period end date to when you want it to stop. For a trial extension instead, set status
`TRIALING` and push the trial end date out.

**Someone paid but has no access.** Check RevenueCat first to confirm the purchase actually
completed. If it did and the app still disagrees, the webhook was probably missed — hourly
reconciliation only ever removes access, so it will not repair this. Set them right by hand in
the Users tab.

**Someone says they got no text.** SMS tab → find their number → read the status. Sent means it
left the building. Failed shows the provider error. Nothing at all means the app never tried —
check the relevant rule is switched on in Alerts.

**Set up a new organisation customer.** Orgs → Create → send them the invite code. To give them
a manager, pick the person from the Add manager dropdown; they need to have registered, but no
longer need to be an unattached Individual first. Then add Communities inside the organisation
for their teams or sites.

**Get data out.** Settings → Export, for a CSV per dataset or a full JSON backup. For check-ins
specifically, the Activity tab exports whatever your current search and filters show.

**Add another admin.** Users → open them → Role → Platform Admin → Save. They need a verified
mobile number.

**Check what a reminder run would do before sending.** Alerts → Preview Daily Reminders. It sends
nothing until you press the send button inside the preview.

**Stop everything immediately.** Set `MAINTENANCE_MODE=true` in Railway. Faster and more complete
than switching rules off one at a time.

---

## 14. Troubleshooting

| Symptom | Look at | Usually means |
|---|---|---|
| "I never got my code" | SMS tab, their number | Sent → their handset or network. Failed → read the provider error. Nothing → the app never tried |
| Reminders not arriving | Alerts → Daily Reminder switch, then Preview | Rule switched off, or the preview shows everyone skipped because they had already checked in |
| Someone missing from the manager dropdown | Users tab | They have not registered yet, or they already manage that organisation |
| Paid but locked out | RevenueCat, then Users tab | Missed webhook — fix by hand; reconciliation only ever removes access |
| Wipe button will not enable | Settings → Export | No backup in the last hour. Download one, or tick the test-data box |
| Cannot sign in to the console | §1, lockout recovery | Needs a Railway login, not the console |
| Red banner about the admin password | Settings → Admin access | Still on the old published default. Change it now |
| Texts sending when they should not | Railway variables | Set `MAINTENANCE_MODE=true` to stop everything, then investigate |

---

## 15. Glossary

| Term | Means |
|---|---|
| **Check-in** | One person recording how they are doing, as Green, Amber or Red, optionally with a note and a photo |
| **Connection** | A mutual link between two people, so they can see each other's check-ins and be alerted |
| **Organisation** | A customer — a company, charity or club that has bought Check-In for its people |
| **Community** | A group of people inside an organisation, with its own invite code and visibility mode |
| **Manager** | Someone who can see their organisation's or community's dashboard and members' check-ins |
| **Entitlement** | RevenueCat's record of whether someone is entitled to premium access right now |
| **RevenueCat** | The service handling in-app purchases across Apple and Google. The source of truth for who has paid |
| **Railway** | Where the server runs. Environment variables and deploys live there |
| **Reconciliation** | The hourly job that checks live subscriptions against RevenueCat and expires lapsed ones |
| **Red Alert** | The message sent to a person's connections when they check in as needing support |
| **BST / GMT** | British Summer Time and Greenwich Mean Time. Reminder times follow UK local time and switch automatically |

---

## 16. When you need a developer

- Restoring data from a backup file
- Changing prices, plans or what a subscription unlocks
- Store-level promotions in App Store Connect or Play Console
- Anything requiring a database change or a Railway environment variable,
  including `MAINTENANCE_MODE` and admin lockout recovery

Everything else on this page you can now do yourself.
