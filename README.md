# Club Mahj

Next.js + Supabase site for a mahjong club: member sign-up, public open-game invites, and a challenge ladder.

## Run it
1. `npm install`
2. Create a free project at supabase.com. In **SQL Editor**, paste and run `supabase/schema.sql`.
3. Copy `.env.example` to `.env.local` and fill in the project URL and anon key (Project Settings -> API).
4. In Supabase **Authentication -> URL Configuration**, set the Site URL to your domain and add `https://YOUR-DOMAIN/auth/callback` as a redirect URL.
5. `npm run dev` (or deploy to Vercel and add the same two env vars).

Without the env vars the site runs in **preview mode** with sample data, handy for showing the client.

## Admin and member approval
Run `supabase/admin.sql` in the SQL Editor (after `payments.sql` and `membership.sql`). Everyone already signed up is approved; new sign-ups wait for an admin. Then make the first admin:

```sql
update public.profiles set is_admin = true, member_status = 'approved'
 where id = (select id from auth.users where email = 'owner@example.com');
```

A member is someone an admin has approved **and** who has paid for the current month (the 3 grace days count). At `/admin` the admin approves applications (the person gets an email with a link to pay), gives free months or sets a paid-through date (for comps, or people who paid another way; every change is logged with who and why), and runs a sale price for a set time. The admin tools need `SUPABASE_SERVICE_ROLE_KEY`.

## Open sign-up (no approval wait)
Run `supabase/open-signup.sql` in the SQL Editor (after `admin.sql`). It adds two switches at `/admin/pricing#signup`: **approve new sign-ups automatically**, and **free membership for new sign-ups until** a date. Running the file turns both on for the December 2026 trial (free through Dec 31) and approves everyone who was waiting, with the same free time. A free membership is a normal membership row (logged in `membership_adjustments` as "Free membership for new sign-ups"), so free members reserve tables and sit at open play free like paying members. Nothing renews by itself. Untick the box and clear the date to go back to approval.

Then run `supabase/free-membership-everyone.sql` too. It gives the same free time to every account that isn't marked "not approved" (people approved earlier who never paid, and lapsed members), and adds a **Get my free membership** button on `/membership`. While the offer runs, reserving a table, asking to join, or using an invite link makes the person a free member first, so nobody is asked for a membership payment or the drop-in fee. Paid lessons and classes (the Book button) still cost what they cost.

## No email confirmation
Sign-up signs people straight in. For that, turn off **Confirm email** in Supabase (**Authentication -> Sign In / Providers -> Email**), then run `supabase/confirm-existing-users.sql` once so anyone who signed up earlier and never confirmed can sign in.

## Club calendar
Run `supabase/calendar.sql` in the SQL Editor (after `admin.sql`). At `/admin/calendar` the admin publishes open play, club tables, and lessons or classes, once or weekly for up to 26 weeks, and can edit, cancel or restore them. Open play and club tables share the club's 3 tables, and sessions at the same time can't use more than that between them. Lessons and classes have their own 4th table, so they never take one of the 3, open play can never use it, and only one lesson runs at a time. (Optional: `supabase/lesson-table.sql` tidies the saved table count on upcoming lessons and lists any lessons that overlap.) Everyone sees the calendar at `/calendar` (Eastern time); lessons linked to a paid course get a Book button that pays through Clover. (The old /academy page now redirects to the calendar.)

## Table reservations and invite links
Run `supabase/reservations.sql` in the SQL Editor (after `calendar.sql`). Members (approved and paid up) reserve one of an open-play session's tables from `/calendar`, for free; the table seats 4, and since `seat-management.sql` all 4 start open (see Managing seats). On the table page the host copies an invite link (`/t/...`): members take a seat through it, and anyone else with an account pays the drop-in fee (see Asking to join a table). Without the link only members can sit. Hosts can rename a table, move it to another open session (right up until it starts), or cancel it up to 24 hours before it starts. Tables can no longer be posted freely; every new table comes from the calendar. All of this is enforced by database functions, not just the pages. Pressing **Reserve a table** opens a confirm page first (`/calendar/reserve`); nothing is held until the member presses **Confirm reservation**, and Back or Cancel leaves the table free. If your database was set up when the club had 4 tables, also run `supabase/three-tables.sql`.

## Asking to join a table
Run `supabase/table-requests.sql` in the SQL Editor (after `reservations.sql`). The calendar now shows who reserved each open play table. Anyone with an account (member or not, approved or not; just not a rejected one) opens a table and presses **Ask to join**, with an optional note. The host gets an email and accepts or declines on the table page, and the person gets an email with the answer.

- A **member** who is accepted is seated straight away; open play stays free for members.
- Anyone **else** who is accepted gets a held seat and a **Pay with Clover** button for the drop-in fee. The fee is paid after the host accepts, so nobody pays for a seat they don't get. The Clover webhook seats them once the payment is confirmed. If the table was cancelled or filled in the meantime, the request is marked paid so the club can refund it.
- The admin sets the drop-in fee at `/admin/pricing` (default $10; $0 makes drop-ins free). A change applies to people accepted from then on.
- Only members can reserve tables, as before. At open play, members join someone's table by asking (or through the link) instead of taking a seat directly.
- **Invite links** (run `supabase/invite-fee.sql` after `table-requests.sql`): the link skips asking the host, but not the fee. A member who opens it is seated free; anyone else with an account (not a rejected one) gets a held seat and pays the drop-in fee, the same way as an accepted request.

## Managing seats
Run `supabase/seat-management.sql` in the SQL Editor (after `invite-fee.sql`).

- **Nobody is seated automatically.** Reserving a table leaves all 4 seats open for players, whether a member or an admin reserved it. A host who's playing presses **Take a seat myself** on the table page. Admins can reserve without a membership and can set up more than one table in a session.
- **Hosts (and admins) manage seats.** On the table page, **Manage seats** adds someone with an account to an open seat, and **Change** next to a name takes them out or puts someone else in that seat. Every change needs a reason: member, paid the drop-in fee in person, will pay online (their seat is held and they're emailed a pay link), host's guest, comp, make-up for a cancelled game, staff or teacher, or other (with a note). Removing someone asks why too: they asked to leave, no-show, moved to another table, added by mistake, or other. The person is emailed, and the table keeps a **Seat history**. Admins can do all of this at any table.
- **Giving up a seat.** Anyone with a seat can press **Give up my seat** until the table starts. The seat opens straight away. If they paid for it (online, in person, or with a credit) they get a **credit** for their next drop-in seat instead of a refund; the credit is used automatically the next time a host accepts them or they use an invite link. While the seat is still open they can press **Take my seat back** (their credit pays for it again). The host is emailed each time.
- **Changing the date/time.** Hosts and admins can move a table to another open play session right up until it starts, even inside the last 24 hours. Everyone at the table is emailed the new time. **Cancelling** still closes 24 hours before.
- Credits live in the `seat_credits` table and seat changes in `seat_changes` (Supabase **Table Editor**). The member dashboard shows anyone's unused credits.

## Flyers and Contact us
Run `supabase/content.sql` in the SQL Editor (after `admin.sql`); it also creates the public `flyers` storage bucket. At `/admin/flyers` the admin uploads a flyer picture (JPEG, PNG or WebP, up to 4 MB, checked by its bytes) with optional dates and link; current flyers show on the home page and the calendar. `/contact` saves each message (3 per address per hour, plus a hidden spam trap) and emails it to `CONTACT_EMAIL` (or the address in `EMAIL_FROM`) with the sender as reply-to. The admin reads them at `/admin/messages`.

## Videos
Run `supabase/videos.sql` in the SQL Editor (after `content.sql`); it creates the `videos` table and the public `videos` storage bucket. At `/admin/videos` the admin uploads an MP4, MOV or WebM video with a title and optional description, and it shows on the public `/videos` page (linked in the menu). The file goes from the browser straight to Supabase Storage with a one-time upload address, so it skips Vercel's 4.5 MB request limit; a progress bar shows while it uploads.

Size and cost: Supabase's Free plan allows at most **50 MB per file** (about a minute of 1080p phone video), 1 GB of storage in total, and 5 GB of downloads a month, and each time someone watches a video counts toward that. The Pro plan ($25/month) allows files up to 500 GB, includes 100 GB of storage and 250 GB of downloads, then charges about $0.02 per GB stored and $0.09 per GB downloaded. To allow bigger files on Pro, raise the global limit in Supabase **Storage -> Settings**, run the `update storage.buckets ...` line in `videos.sql` with the new size, and set `VIDEO_MAX_MB` in Vercel to match. iPhone videos play everywhere when the camera is set to **Most Compatible** (Settings -> Camera -> Formats); the default HEVC format may not play in some browsers.

## Ladder seasons
Run `supabase/ladder-seasons.sql` in the SQL Editor (after `reservations.sql`). At `/admin/ladder` the admin sets up seasons of 5 to 9 weeks (starting on a Sunday, never overlapping), chooses how many sessions a week count (default 2) and how many a player needs for the average board (default 3), edits or removes logged scores, and closes a season to make it final.

Players reserve a club table, play a session of 4 NMJL games, and any of the 4 at the table logs who won each game on the table page: the winner, the hand's value, who threw the winning tile (or self-drawn), and jokerless. The site works out the points (`lib/ladder.ts`): the winner collects the value from each player, the discarder pays double, everyone pays double on a self-drawn hand, jokerless doubles it all, and a wall game scores 0. `/ladder` shows two boards: points (each player's best sessions each week, added up) and average (all sessions, once a player has enough). Arrows show places moved since the week began, so names climb and drop as tables are logged. The old challenge ladder is read-only at `/ladder/classic`.

## What is in it
- `/join`, `/signin`, `/dashboard`: accounts and member profile (level, style, city)
- `/games`, `/games/new`, `/games/[id]`: public open invites; members post, take and release seats (4-seat cap enforced in the database)
- `/ladder`: public season standings with movement arrows (see Ladder seasons above); `/ladder/classic` keeps the old challenge ladder's final standings.

## Ideas for next
Email notifications, Stripe membership ($50/mo on the old site), event calendar, profile photos.
