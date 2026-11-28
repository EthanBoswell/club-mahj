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

## Club calendar
Run `supabase/calendar.sql` in the SQL Editor (after `admin.sql`). At `/admin/calendar` the admin publishes open play, club tables, and lessons or classes, once or weekly for up to 26 weeks, and can edit, cancel or restore them. The club has 4 tables, and sessions at the same time can't use more than that between them. Everyone sees the calendar at `/calendar` (Eastern time); lessons linked to an Academy course get a Book button.

## Table reservations and invite links
Run `supabase/reservations.sql` in the SQL Editor (after `calendar.sql`). Members (approved and paid up) reserve one of an open-play session's tables from `/calendar`, for free; the table seats 4 and they hold the first seat. On the table page the host copies an invite link (`/t/...`): anyone with an approved account can take a seat through it, member or not, and guests don't pay. Without the link only members can sit. Hosts can rename a table, move it to another open session, or cancel it up to 24 hours before it starts. Tables can no longer be posted freely; every new table comes from the calendar. All of this is enforced by database functions, not just the pages.

## Flyers and Contact us
Run `supabase/content.sql` in the SQL Editor (after `admin.sql`); it also creates the public `flyers` storage bucket. At `/admin/flyers` the admin uploads a flyer picture (JPEG, PNG or WebP, up to 4 MB, checked by its bytes) with optional dates and link; current flyers show on the home page and the calendar. `/contact` saves each message (3 per address per hour, plus a hidden spam trap) and emails it to `CONTACT_EMAIL` (or the address in `EMAIL_FROM`) with the sender as reply-to. The admin reads them at `/admin/messages`.

## What is in it
- `/join`, `/signin`, `/dashboard`: accounts and member profile (level, style, city)
- `/games`, `/games/new`, `/games/[id]`: public open invites; members post, take and release seats (4-seat cap enforced in the database)
- `/ladder`: public standings. Members join at the bottom, challenge up to 3 spots above, the opponent accepts, one reports the result and the other confirms. If the challenger wins they take the higher rank and everyone between slides down one.

All ladder changes run through database functions (see the schema), so ranks can't be edited directly from the browser.

## Ideas for next
Admin tools to correct a result, email notifications, Stripe membership ($50/mo on the old site), event calendar, profile photos.
