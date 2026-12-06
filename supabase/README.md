# Learnpedia Supabase setup

This folder contains the starting database schema and row-level security setup for the Learnpedia LMS.

## Files

- `schema.sql`: base tables and enumerations.
- `rls.sql`: triggers, security policies, and automatic profile creation.
- `seed.sql`: repeatable demo course, modules, quizzes, enrollments, and announcement data.
- `advanced-courses-seed.sql`: repeatable three-module course with nested submodules, videos, prerequisites, quizzes, and enrollments.
- `payment-migration.sql`: upgrade an existing database with subscription-owned enrollments.
- `registration-profile-migration.sql`: upgrade an existing database for the expanded signup fields.
- `module-video-urls-migration.sql`: upgrade an existing database to support multiple module video links.
- `cbt-question-bank-migration.sql`: add the CBT question bank, student attempts, and answer storage.
- `cbt-exam-topics-migration.sql`: add JAMB/UTME or WAEC/NECO categories and topics to the CBT bank.
- `events-notifications-migration.sql`: add staff-managed events, student RSVPs, and in-app event notifications.
- `migrations/20260616000000_course_messaging.sql`: add instructor-student course messaging to an existing database that does not already have those tables.
- `migrations/20261103000000_course_enrollments.sql`: separate learner enrollment from content access and preserve historical course activity.
- `migrations/20261107000000_school_partnership_interests.sql`: store school partnership interest submissions with access limited to the server service role.
- `migrations/20261110000000_organization_partnership_interests.sql`: store non-school organization applications separately, with access limited to the server service role.
- `migrations/20261112000000_bulk_course_import.sql`: create course drafts and nested modules/lessons atomically from a validated Word import.
- `migrations/20261113000000_append_course_import.sql`: append validated Word-import modules atomically to an existing course.
- `migrations/20261114000000_instructor_activity_course_updates.sql`: record staff sign-ins and refresh course update timestamps when modules change.
- `migrations/20261127000000_school_partnerships_and_memberships.sql`: create school workspaces, school-scoped roles, multi-school affiliations, expiring invite links and join codes, and the admin approval flow for school applications.
- `migrations/20261127100000_school_performance_reporting.sql`: add per-school student consent, revoke it when membership ends, and enable consent-filtered performance reporting.
- `migrations/20261127110000_fix_school_approval_role_enum.sql`: fix school approval for the valid `app_role` enum values on databases that already applied the original school-workspace migration.
- `migrations/20261203000000_school_entitlements_and_capacity.sql`: add Basic/Pro school term entitlements, super-admin entitlement grants, and transactional student/teacher paid-seat assignments separate from school affiliation.
- `migrations/20261203190000_school_billing_and_coupons.sql`: add school-owned invoices, 90-day Paystack entitlement fulfillment, school coupon reservations/redemptions, and admin-managed coupons without changing learner payments.
- `migrations/20261203200000_interactive_lesson_content.sql`: add typed interactive lesson blocks to public modules, preserve them in atomic Word imports, and add School Pro private-course, module, roster, and grace-period tables.
- `migrations/20261203210000_course_content_management.sql`: add transactional module-tree deletion, school-course roster reconciliation, and archive timestamps used for the 28-day student read grace period.
- `migrations/20261203220000_basic_school_learning_resources.sql`: create Basic/Pro school resource and student-target tables, a private PDF bucket, and a server-only transactional publishing function.
- `migrations/20261203230000_school_classes_and_class_resource_targets.sql`: add school-scoped academic-year classes, multi-class student rosters, class-targeted resources, and server-only class/resource RPCs.
- `migrations/20261203240000_school_pro_class_course_targets.sql`: add School Pro course-to-class assignments, class-derived student grants with a 28-day read grace period, and server-only transactional assignment RPCs.
- `migrations/20261203250000_school_pro_course_progress_and_quizzes.sql`: add private School Pro quizzes, server-graded attempts, lesson completions, current-access write checks, and server-only assessment RPCs.
- `migrations/20261204100000_school_coupon_50_percent_tier.sql`: allow privately issued 50% school coupon discounts in addition to the existing 60% and 100% tiers.
- `migrations/20261206140000_module_image_alt.sql`: add optional alternative text for public module images. Apply it to existing databases before deploying code that saves module image descriptions; the baseline schema already includes the column for new databases.

## Recommended Supabase setup

1. Create a new Supabase project.
2. Open the SQL editor and run `schema.sql` first.
3. Run `rls.sql` second.
   - The baseline schema already includes course messaging. Do not run `migrations/20260616000000_course_messaging.sql` on top of this fresh schema; it is only for an existing database that lacks those tables.
4. Run `migrations/20261103000000_course_enrollments.sql` to configure the enrollment/progress policies.
5. Run `migrations/20261107000000_school_partnership_interests.sql` to enable the school partnership form and admin inbox.
6. Run `migrations/20261110000000_organization_partnership_interests.sql` to enable applications from other organizations.
7. Run `migrations/20261112000000_bulk_course_import.sql` to enable atomic bulk course draft creation.
8. Run `migrations/20261113000000_append_course_import.sql` to enable appending modules to existing courses.
9. Run `migrations/20261114000000_instructor_activity_course_updates.sql` to enable instructor login activity and course content update timestamps.
10. Run `migrations/20261127000000_school_partnerships_and_memberships.sql` after the school partnership interest migration to enable school workspaces and affiliations.
11. Run `migrations/20261127100000_school_performance_reporting.sql` to enable school performance consent and reports.
12. Run `migrations/20261127110000_fix_school_approval_role_enum.sql` to ensure the school approval RPC checks only valid platform roles. This is safe to run on a fresh setup as well.
13. Run `migrations/20261203000000_school_entitlements_and_capacity.sql` after the school membership, reporting, and approval-fix migrations.
14. Run `migrations/20261203190000_school_billing_and_coupons.sql` after the school-entitlements migration.
15. Run `migrations/20261203200000_interactive_lesson_content.sql` after the course-import migrations and school billing migration. It adds `modules.content_blocks` and School Pro private-course tables; existing Markdown lessons remain unchanged. The new school tables are accessible only through authorized server APIs.
16. Run `migrations/20261203210000_course_content_management.sql` after the interactive lesson migration to enable safe module-tree deletion, school roster updates, and the 28-day read grace period after course archiving.
17. Run `migrations/20261203220000_basic_school_learning_resources.sql` after the school entitlement and membership migrations to enable school resources and private PDF storage. Do not make the storage bucket public; all resource APIs use server-side membership, entitlement, seat, and target checks.
18. Run `migrations/20261203230000_school_classes_and_class_resource_targets.sql` after the school resource migration. It enables school classes and class-wide resource targeting; access is still checked server-side against current class membership, school membership, entitlement, and student seat.
19. Run `migrations/20261203240000_school_pro_class_course_targets.sql` after the school class migration. It enables class assignments for School Pro private courses and the corresponding class-roster grant and 28-day grace-period tracking.
20. Run `migrations/20261203250000_school_pro_course_progress_and_quizzes.sql` after the School Pro class-course migration. It enables server-only quiz authoring, grading, lesson completion, and student progress reporting. Active school/course access is required to write progress; read-only grace access cannot submit or complete lessons.
21. Run `migrations/20261204100000_school_coupon_50_percent_tier.sql` after the school-billing migration to enable 50% coupons; existing coupon records and redemptions are preserved.
22. Run `migrations/20261206140000_module_image_alt.sql` on existing databases before deploying module image-alt support. It is safe to run on a new database where `schema.sql` has already created the column.
23. Register one user in Learnpedia, promote that user's profile to `super_admin`, then run `seed.sql`.
24. Add the following environment variables to your Vercel app/server:
   - `SUPABASE_URL` and `SUPABASE_ANON_KEY` (or the legacy `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`)
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `STRIPE_SECRET_KEY`
   - `PAYSTACK_SECRET_KEY`
25. Restart the server after setting environment variables.

For a database that has already applied `20261127000000_school_partnerships_and_memberships.sql`, apply `20261127110000_fix_school_approval_role_enum.sql` to update the existing approval RPC. The original function compared the `app_role` enum to the unsupported value `superadmin`, causing PostgreSQL to reject school approvals with an enum error.

The public partner application page lets applicants choose either a school form or a separate other-organization form. Both save through server APIs into separate tables. Anonymous and regular authenticated clients have no direct table access; super admins can review both types in **Admin CMS → Partner applications**.

After applying the school-workspace migration, a Learnpedia administrator can approve a school application once its contact email has a Learnpedia account. Approval creates an active Tier 2 school workspace and grants that account the school administrator role without changing its personal Learnpedia role. School admins can create expiring student join codes and email-bound invitation links for school admins, teachers, and students. Invited users must sign in with the invited email to accept; codes immediately create student affiliations. A new join code revokes the previous active code. Database access to school tables is restricted to the service role; API routes verify the authenticated user and school membership on each operation.

After applying the school-entitlements migration, Basic and Pro plan limits are available to the server. A super administrator may grant a dated school entitlement through the server API as an operational override. School affiliation remains separate and can be created without a paid entitlement; assigning a paid student or teacher seat requires an active entitlement and enforces its capacity. School administrators can inspect the entitlement and active seat assignments through the school API. These grants are operational controls, not payment records; do not treat them as a substitute for verified school checkout.

After applying the school-billing and school-coupon-tier migrations, school admins can preview and pay for a Basic/Pro 90-day term through a separate school UI backed by the existing Paystack integration. School invoices and entitlements are separate from learner payments and subscriptions. Super admins can privately create 50%, 60%, or 100% school coupons. The codes are not published or seeded; share them directly with pilot schools. Coupons may be reused on separate invoices until their usage limit or expiry, and never discount student add-on blocks. Coupon capacity is reserved while Paystack checkout is pending and released on failure; after an hour, school admins can refresh an invoice, which verifies the transaction with Paystack before releasing a failed/abandoned reservation. A 100%-off plan invoice can activate immediately; any add-on blocks remain payable. School bank-transfer submissions, refund requests/admin initiation, and automatic expiry reminders are not included in this checkout build.

Students can explicitly consent to share their past and future Learnpedia quiz scores, completed CBT scores, and project titles/statuses with a specific school. Consent is per-school and can be withdrawn; leaving or removal revokes it automatically. Withdrawal stops future access but cannot retract information already viewed by school staff. School administrators only receive results for active student members with current consent. Reports load 50 results per assessment category at a time, with a **Load more results** action for older records. Project links and descriptions are not included. This initial self-consent flow does not implement guardian authorization.

School/group feed posts, external exam imports, and Tier 3 private courses are not yet included. School join-code and invitation links should be shared only with intended users.

School Pro quizzes are private to the server: student course-detail responses omit correct answers, attempts are scored against the stored quiz revision, and answer explanations are returned only after submission. Passing the current quiz revision records lesson completion; lessons without a published quiz can be marked complete manually. Staff progress reports cover active direct and class-based course assignments. Apply the assessment migration before deploying these features.

For safe browser testing, create accounts in a dedicated staging Supabase project and follow [`LOCAL_TEST_ACCOUNTS.md`](../LOCAL_TEST_ACCOUNTS.md). The in-memory sample accounts are not used by the running app.

## Instructor activity and course updates

The **Admin CMS → Users** page shows each instructor's last recorded sign-in. Tracking starts after this migration and the updated application are deployed; earlier sign-in history is not available. Course cards show the last update time, including course module and lesson additions, edits, and deletions.

## Bulk course import

In **Admin CMS → Courses**, staff can download `client/public/templates/learnpedia-course-import-template.docx`, replace all bracketed examples, then upload the `.docx` document (up to 5 MB) for validation and preview before importing it. Word Heading 1/2/3 styles and Markdown `#`/`##`/`###` headings are supported for the course title, modules, and lessons. One module is enough, but every module needs at least one lesson with explanation content. Introductory text before the first course-title heading is ignored. Lesson paragraphs and lists become Markdown in their original order; pasted Markdown bold is preserved. Put `Image: https://...` and `Video: https://...` on separate lines under a lesson; image links stay at that exact position in the explanation.

The importer supports external HTTP(S) image links and YouTube video links only. Embedded Word images, audio, quiz questions, flashcards, H5P, and non-YouTube video links are not supported. A new import creates an unpublished draft assigned to the signed-in staff member. To add more content later, choose an existing course the staff member can manage; new modules are appended without replacing existing content or changing the course title and description. This also works for published courses. Number modules from 1 within each document; Learnpedia assigns them the next module numbers in the selected course. Quizzes can still be added using the existing quiz workflow.

## Enrollment and access are separate

`course_enrollments` records a student's decision to participate in a course. Students enroll from a published course card when self-enrollment is enabled; instructors can enroll students in courses assigned to them, and super admins can view progress across all courses. Enrolling does not grant paid access.

`user_courses` remains the content-access grant table used for subscription-owned access. Subscription access can unlock course content without automatically enrolling the student. The migration backfills prior manual enrollments and students who already have module completions or quiz attempts, so existing learning history is not lost.

Instructors can see individual progress only for courses assigned to them. Course progress includes module completion, latest quiz scores/pass status, and last recorded learning activity; it does not infer time spent or general engagement.

For an existing database, ensure `payment-migration.sql` has added `user_courses.access_source`, then apply `migrations/20261103000000_course_enrollments.sql` before deploying the enrollment and learner-progress UI. It creates the enrollment table, transfers historical participation, and updates row-level security so students cannot grant themselves content access by inserting into `user_courses`.

For an existing Supabase project, run `registration-profile-migration.sql` in the SQL Editor before accepting new signups. The migration adds nullable profile columns and updates the auth-user trigger so new account metadata is copied into `public.profiles`. Existing profiles remain valid and their new fields will be `NULL`.

For an existing project, run `cbt-question-bank-migration.sql` in the SQL Editor before using **Admin CMS -> CBT question bank** or student CBT practice. It creates the separate question, attempt, and answer tables and enables row-level security; authenticated server APIs use the service-role client after checking the student's or staff member's Supabase identity and role.

For an existing CBT installation, run `cbt-exam-topics-migration.sql` before deploying the exam-card and topic-selection experience. Existing questions remain uncategorized and are not offered to students until a teacher selects them in the question bank and bulk-assigns an exam category and topic. Reclassified published questions return to draft so teachers can review them before publishing under the new category.

For an existing project, run `events-notifications-migration.sql` in the SQL Editor before using Events. It adds event scheduling, RSVP records, and per-student in-app notifications. Notifications are generated idempotently for each published event revision, including cancellations.

## Password reset

The frontend routes are:

```text
/forgot-password
/reset-password
```

The flow uses Supabase Auth directly. No password-reset endpoint or password storage is required in Express.

In Supabase, open **Authentication -> URL Configuration** and add these redirect URLs:

```text
http://localhost:5000/reset-password
https://your-production-domain.com/reset-password
```

Set the site URL to your main application URL, for example:

```text
http://localhost:5000
```

In **Authentication -> Email Templates -> Reset Password**, make sure the template includes Supabase's recovery link variable:

```text
{{ .ConfirmationURL }}
```

Test the flow by opening `/forgot-password`, entering a registered email, clicking the email link, and choosing a new password on `/reset-password`. The reset link is short-lived and must not be copied into application storage or sent to the Express backend.

## Local commands

Run the application after configuring `.env.local`:

```powershell
npm run dev
```

The server now uses Supabase for courses, modules, quizzes, enrollments, module completions, quiz attempts, projects, profiles, and announcements. The old `npm run db:push` command is not part of the Supabase workflow.

## Course creation test

Run `advanced-courses-seed.sql` in the Supabase SQL Editor to create the final test course:

```text
Modern Web Development
```

It contains three modules:

- Web Foundations
- HTML Structure, nested under Web Foundations
- CSS Layout and Responsive Design, nested under HTML Structure

The course includes video URLs, prerequisites, quizzes, publication, and student enrollment. The final query in the script reports the module, quiz, and enrollment counts.

In the app, teachers and admins create courses from **Admin CMS -> Courses**. The API writes through the Supabase storage adapter, and new course, module, and quiz IDs come from Supabase. A newly created course starts unpublished; publish it from the course editor before checking the student dashboard.

For an existing project, run `module-video-urls-migration.sql` in the Supabase SQL editor before deploying the multiple-video module editor. It creates `modules.video_urls` and copies each existing `video_url` into the new array column. New projects receive the column from `schema.sql`.

## Paystack setup

For an existing database, run `payment-migration.sql`, `subscription-expiry-migration.sql`, and `manual-payment-approval-migration.sql` in that order. For a new database, run `schema.sql`, `rls.sql`, `payment-migration.sql`, `subscription-expiry-migration.sql`, and `manual-payment-approval-migration.sql`.

Set these server-side variables locally and in Vercel:

```env
PAYSTACK_SECRET_KEY=sk_test_your_paystack_test_secret
PAYSTACK_CALLBACK_URL=http://localhost:5000/profile
```

Plan prices are configured in `shared/payment-plans.ts` and enforced by the server. The browser never receives the Paystack secret key.

Configure the Paystack webhook URL as:

```text
https://your-api-domain.com/api/payments/paystack/webhook
```

Only a verified `charge.success` event updates `profiles.has_active_subscription`, records a successful payment, and grants published-course access. Failed and refunded events revoke subscription-owned access while preserving manual enrollments.

## Role model

- `student`: normal learner
- `instructor`: course owner / teacher
- `admin`: LMS manager
- `super_admin`: global platform owner

## MVP flow

- Student signs up
- A profile row is created automatically
- Student browses published courses
- Student enrolls using either self-serve or restricted access
- Instructor creates modules and announcements
- Student completes modules and quizzes
- Payment is captured via Stripe or Paystack when the subscription gate is triggered

## Deployment plan

Use Vercel for the frontend and serverless API layer. Use Supabase for auth, database, and role-based access control. Keep Stripe or Paystack webhooks in serverless functions or a dedicated backend that verifies payment status and updates the `profiles` and `payments` tables.

## Vercel deployment

This repository includes `vercel.json` and `api/index.ts`. Vercel serves the Vite build from `dist/public` and routes `/api/*` requests to the existing Express route handlers as a serverless function.

If API requests fail with `FUNCTION_INVOCATION_FAILED` despite a successful build, see [Vercel API Runtime Failures](../VERCEL_API_RUNTIME_TROUBLESHOOTING.md).

Add these variables in **Vercel -> Project Settings -> Environment Variables** for Preview and Production:

```env
SUPABASE_URL=https://your-project-id.supabase.co
SUPABASE_ANON_KEY=your-anon-public-key
SUPABASE_SERVICE_ROLE_KEY=your-server-only-service-role-key
PAYSTACK_SECRET_KEY=sk_live_or_sk_test_your-secret
```

The server derives plan prices from `shared/payment-plans.ts`.

`PAYSTACK_CALLBACK_URL` is optional on Vercel: the server builds the HTTPS Profile URL from Vercel's production hostname, or the deployment hostname for previews. Set it explicitly if you use a different public URL. Other production hosts must provide this variable as an HTTPS URL.

The Supabase URL and anon key are public client configuration. The Vite build explicitly maps the unprefixed names to the client's `import.meta.env` values; alternatively, retain the `VITE_` names. Mark these two values as **Config** in Vercel, not Sensitive. Keep service keys without a `VITE_` prefix and private. Do not upload `.env.local`. Configure these Supabase redirect URLs for password reset:

```text
https://your-project.vercel.app/reset-password
https://your-production-domain.com/reset-password
```

Configure the Paystack webhook as:

```text
https://your-project.vercel.app/api/payments/paystack/webhook
```

The Vercel deployment uses the same-origin `/api/*` paths already used by the frontend. A successful build alone does not verify external Supabase credentials or Paystack webhook delivery; test login, course creation, password reset, checkout, and a signed webhook after deployment.
