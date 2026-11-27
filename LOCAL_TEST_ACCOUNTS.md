# Staging Test Accounts

Use a dedicated Supabase staging project for browser-based testing. Do not create test accounts or run test setup SQL against production.

The server currently uses `SupabaseStorage` in every runtime environment. The sample users in `MemStorage` are for automated tests only and cannot sign in to the running application.

This file is a setup checklist; no Supabase test accounts have been created yet.

## Accounts to create

Register accounts through the staging app (or create confirmed test users in the staging Supabase Auth dashboard). Use mailboxes you control.

| Account | Initial Learnpedia role | Test purpose |
|---|---|---|
| Platform reviewer | `student`, then promote to `super_admin` in staging | Approve school applications |
| School A contact | `student` | Submit a school application; becomes School A administrator after approval |
| School B contact | `student` | Submit a second application; becomes School B administrator after approval |
| Teacher | `student` | Accept a School A invitation with the `teacher` school role |
| Multi-school learner | `student` | Join both schools and verify multiple affiliations |
| School A learner | `student` | Join only School A and test removal/leave behavior |
| Unaffiliated learner | `student` | Confirm a non-member cannot view school member data |

School roles are separate from personal Learnpedia roles. Do not promote the teacher or learners to global staff roles.

## 1. Create a separate Supabase staging project

1. In the Supabase Dashboard, create a **new project** named something unmistakable, such as `Learnpedia Staging`. Do not reuse the production project.
2. Save the database password in your password manager. In **Project Settings → API** (or **API Keys**), copy the staging **Project URL**, **anon/publishable key**, and **service-role/secret key**.
3. In **Authentication → Providers → Email**, enable email/password sign-in. Keep email confirmation enabled if you have inboxes for the test users; otherwise, you may disable confirmation **in staging only**.
4. In the staging **SQL Editor**, run the schema and migrations in this order:
   - `supabase/schema.sql`
   - `supabase/rls.sql`
   - `supabase/migrations/20261103000000_course_enrollments.sql`
   - `supabase/migrations/20261107000000_school_partnership_interests.sql`
   - `supabase/migrations/20261110000000_organization_partnership_interests.sql`
   - `supabase/migrations/20261112000000_bulk_course_import.sql`
   - `supabase/migrations/20261113000000_append_course_import.sql`
   - `supabase/migrations/20261114000000_instructor_activity_course_updates.sql`
   - `supabase/migrations/20261127000000_school_partnerships_and_memberships.sql`
   - `supabase/migrations/20261127100000_school_performance_reporting.sql`
   - `supabase/migrations/20261127110000_fix_school_approval_role_enum.sql`

   The baseline `schema.sql` already creates the course-messaging tables, so do **not** also run `20260616000000_course_messaging.sql` on this fresh project.

## 2. Point the local app at staging

Stop the dev server before changing local settings. Back up any existing local environment file securely outside the repository, then set the staging values in the ignored `.env.local` file:

```env
VITE_SUPABASE_URL=https://<staging-project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<staging-anon-key>
SUPABASE_URL=https://<staging-project-ref>.supabase.co
SUPABASE_ANON_KEY=<staging-anon-key>
SUPABASE_SERVICE_ROLE_KEY=<staging-service-role-key>
```

Use the **same staging project** for all values. Never prefix the service-role key with `VITE_`, commit it, or paste it into chat. Do not change Vercel/production environment variables for local testing.

Restart with `npm run dev`. Before signing in, compare the project reference in `VITE_SUPABASE_URL` with the staging project reference shown in the Supabase Dashboard.

## 3. Create accounts and run the smoke test

1. Register the accounts above and confirm their `profiles` rows exist.
2. In the staging SQL editor, promote only the reviewer account:

   ```sql
   update public.profiles
   set role = 'super_admin'
   where lower(email) = lower('reviewer-address@your-controlled-test-domain');
   ```

   Replace the example address with the reviewer account's email. Verify exactly one profile was updated before proceeding.
3. Submit two school partnership applications using the School A and School B contact emails. Approve both from **Admin CMS → Partner applications**.
4. Sign in as each school administrator. Create a student join code and an invitation for the teacher. Accept the invitation while signed in as the invited teacher.
5. Join both schools as the multi-school learner. Join only School A as the second learner.
6. Verify each user's **My Schools** page shows only their active affiliations. Verify the unaffiliated learner receives no school-member data. Test that a school admin can remove a member and that a learner can leave without losing the account.
7. Confirm an invitation cannot be accepted by another email, expired/replaced join codes fail, and the admin account is still a personal account with a separate school-scoped administrator role.

Use staging-only test data. Remove these accounts and applications from staging when they are no longer needed.
