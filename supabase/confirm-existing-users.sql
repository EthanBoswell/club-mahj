-- Club Mahj: no email confirmation step. Run once in Supabase -> SQL Editor, AFTER turning off
-- Authentication -> Sign In / Providers -> Email -> "Confirm email" in the Supabase dashboard.
--
-- Turning the setting off lets new sign-ups in straight away, but anyone who signed up before and never
-- clicked the confirmation link is still stuck ("Email not confirmed" when they sign in). This marks
-- them confirmed so they can sign in with the password they chose. Safe to run more than once.
update auth.users
   set email_confirmed_at = now()
 where email_confirmed_at is null;
