# Learnpedia School Partnerships and Private Courses

**Status:** School applications, workspaces, affiliations, invitations/join codes, consent-gated reporting, paid seats, checkout, and coupons are implemented in code. The user reports that the school billing and prior school-learning migrations have been applied. Public-course reveal/flashcard blocks, print-to-PDF, and module edit/delete are implemented in code. School Pro private courses support class and individual assignment, searchable/paginated student assignment, CSV roster matching with grace access, course/module editing, module-tree deletion, archive/restore, authorized lesson viewing/printing, sequential lesson navigation, a collapsible module sidebar, learner progress, server-graded quizzes, and student-to-course-owner messaging. New or updated school-course quizzes require at least five questions; passing a quiz gates every later lesson, while quizless lessons remain accessible. Students can browse school course cards and request access for school-admin approval; approval grants course-roster access only and never assigns a paid school seat. Basic and Pro schools can publish assigned notes, PDF materials, and assignments through the school learning area; PDF storage is private with server-authorized short-lived download links. Students can select active classes and submit admin-approved requests from School learning; admins can manage seats and create optional class request codes from visible controls. Apply [`20261206000000_school_class_join_requests.sql`](./supabase/migrations/20261206000000_school_class_join_requests.sql), [`20261206010000_school_class_requests_by_id.sql`](./supabase/migrations/20261206010000_school_class_requests_by_id.sql), [`20261207000000_school_private_course_access_requests.sql`](./supabase/migrations/20261207000000_school_private_course_access_requests.sql), [`20261207100000_school_private_course_messaging.sql`](./supabase/migrations/20261207100000_school_private_course_messaging.sql), and [`20261207110000_school_private_course_quiz_progression.sql`](./supabase/migrations/20261207110000_school_private_course_quiz_progression.sql) before deploying the related flows. Bank-transfer review, refunds, automated expiry reminders, and organization workspaces/billing are not implemented.

**Purpose:** Record the current implementation, agreed commercial rules, access boundaries, and a build sequence for school partnerships. This is a product and engineering plan, not a claim that every described capability is live.

## Current implementation

### Schools

Implemented in code:

- ✅ School partnership applications and administrator approval into a school workspace.
- ✅ School-scoped roles (`school_admin`, `teacher`, `student`) without changing a person's personal Learnpedia account role.
- ✅ Multiple school affiliations for one personal account.
- ✅ School join codes and email-bound invitation links.
- ✅ Leaving/removing a school membership without deleting the personal account or learning history.
- ✅ Server-side membership and role checks for school APIs; direct browser access to school tables is revoked.
- ✅ Student self-consent for sharing Learnpedia quiz scores, completed CBT scores, and project titles/statuses with a school.
- ✅ Consent-filtered school reports, paged at 50 results per assessment category.
- ✅ Basic/Pro term entitlement model: ₦50,000 Basic / ₦120,000 Pro, included student and teacher seat limits, and 50-student add-on capacity blocks.
- ✅ Super-admin-only manual entitlement grant endpoint, with term dates and a required reason. This is an administrative grant, not proof or processing of payment.
- ✅ Separate student/teacher seat assignments: school affiliation does not consume paid capacity, while assigning a paid seat requires an active school entitlement and respects its limits.
- ✅ Seat assignment and revocation APIs and member controls for school admins; seats are revoked automatically when a member leaves or is removed. Seat assignment is explicit and uses school-funded capacity; students are not billed.
- ✅ Current school member listing and performance reports require a current school entitlement.
- ✅ School-admin endpoint to read the current entitlement and active student/teacher counts.
- ✅ Separate school billing UI, server-calculated invoice quotes, Paystack checkout, school-specific coupons, and school-only entitlement fulfillment are implemented in code.
- ✅ Public-course lessons support typed tap-to-reveal explanations and flashcards, authored in Admin CMS or the compatible Word importer.
- ✅ Public-course lessons have a print-ready export that includes notes, reveal answers, card fronts/backs, and video links.
- ✅ School Pro staff can create private module/lesson courses, assign active student seats, and use the shared interactive lesson viewer and print export.
- ✅ School course APIs check school status, Pro entitlement, staff role/seat, student membership/seat, and course roster; membership or seat removal starts the 28-day read grace period.
- ✅ Basic/Pro school staff can publish text notes, PDF materials, and assignments to selected students with active memberships and seats. Private PDFs are downloaded through server-authorized short-lived signed URLs.
- ✅ School resource publishing requires an active school entitlement; the same resource tools are available to both Basic and Pro plans.
- ✅ School-scoped classes are grouped by academic year, and a student may be enrolled in multiple classes. Class rosters require active school memberships and student seats; ending either access grant removes the student from those rosters.
- ✅ Staff can search and add eligible students individually or match an uploaded CSV of existing student email addresses to the class roster. CSV upload does not create accounts or assign seats.
- ✅ Students can view active classes and request to join from School learning; an optional class request code is also supported. Requests require active school membership and an assigned student seat, and school administrators approve or decline them.
- ✅ School administrators can create or replace a class request code directly in the class list and review pending requests from class roster management.
- ✅ Private-course rosters show eligible students through server-side search and pagination, preserving selections across pages. CSV matching checks existing eligible student emails only; uploads do not create accounts or assign seats.
- ✅ School students can request access to a published private course, and school admins can approve or decline requests. Approval rechecks active school membership and seat, then grants only the course roster; it does not assign a seat. A denied request may be submitted again.
- ✅ School private-course readers include previous/next lesson navigation across module boundaries, matching the sequential public-course learning flow.
- ✅ Student readers use the shared Learnpedia module sidebar on desktop and a module drawer on mobile. Modules can be expanded or collapsed together; published quizzes gate every later lesson until passed. Quizless lessons remain accessible.
- ✅ Students can open a private course conversation with the course creator/instructor from the reader. Conversations are access-checked against active school membership and course grants.
- ✅ Staff may target school resources to individual students, one or more active classes, or both. Student access is checked against current class membership, class status, school membership, school entitlement, and student seat at read/download time.
- ✅ School Pro courses may be assigned to individual students, active classes, or both. Class-derived grants update with roster changes and retain the established 28-day read grace period when a student leaves a class, the class is archived, or the class target is removed.
- ✅ School Pro learners can submit unlimited quiz attempts. The server grades answers against private quiz data, returns correct answers only after submission, and requires a passing attempt before a learner may continue beyond that lesson. Staff quizzes require at least five questions; the learner-facing manual completion button has been removed.

Not implemented or not validated:

- School identity verification.
- Confirming both school migrations are present in the intended Supabase database and verifying checkout/webhooks there.
- School bank-transfer submission/review, initiating refunds and supporting the 14-day guarantee, and automated expiry reminders.
- Confirm the new School Pro progress/quiz migration is applied to the intended Supabase database before deploying those endpoints.
- Apply and verify [`20261207110000_school_private_course_quiz_progression.sql`](./supabase/migrations/20261207110000_school_private_course_quiz_progression.sql) before deploying private-course quiz gating; learner next/previous navigation and quiz submission must be tested against the intended database.
- Apply and verify [`20261206000000_school_class_join_requests.sql`](./supabase/migrations/20261206000000_school_class_join_requests.sql) and [`20261206010000_school_class_requests_by_id.sql`](./supabase/migrations/20261206010000_school_class_requests_by_id.sql) before deploying the class request APIs; authenticated student/admin flows still need end-to-end testing against the intended database.
- Apply and verify [`20261207000000_school_private_course_access_requests.sql`](./supabase/migrations/20261207000000_school_private_course_access_requests.sql) before deploying the course access request and paginated student-picker APIs; authenticated student/admin flows still need end-to-end testing against the intended database.
- Apply and verify [`20261207100000_school_private_course_messaging.sql`](./supabase/migrations/20261207100000_school_private_course_messaging.sql) before deploying school-course instructor messaging; student and course-owner messaging flows still need end-to-end testing against the intended database.
- Automated invitation email, verified roster enrollment, external-result imports, school posts, and full audit history.

The school approval RPC creates an active workspace, not a paid entitlement. Only a current entitlement unlocks paid school operations. A Learnpedia super administrator can still grant an operational entitlement manually; do not treat approval, workspace status, or a manual grant as a payment record.

### Organizations

The repository supports organization partnership-interest intake, stores submissions, and exposes administrator access to submitted interests. The organization interest form and schema are separate from school applications.

There are no organization workspaces, organization memberships, organization billing, organization coupons, or organization student entitlements. Keep organizations as partnership leads until a separate organization product and authorization model is approved. Do not treat an organization application as an active partnership.

### Learner payments and courses

- ✅ The existing learner plans are ₦1,000 monthly and ₦5,000 yearly in [`shared/payment-plans.ts`](./shared/payment-plans.ts). Keep these prices unchanged.
- ✅ A learner plan unlocks eligible public LearnPedia courses. Do not introduce per-course learner checkout.
- ✅ Existing one-time subscription/coupon records are supported separately from monthly/yearly plans.
- ✅ The Paystack integration, signed webhook handling, payment verification, manual-transfer review, and learner entitlement activation are implemented in the existing payment flow.
- ✅ Current learner payment fulfillment updates the learner's profile and public-course access. It does not create school entitlements.
- ✅ The current coupon migration supports 100%-off learner subscription coupons; its redemption function activates a learner subscription. It is not a school coupon system.
- ✅ The free first-module rule exists for subscription-gated public courses.

## Agreed product and pricing rules

### Learners

- Keep the existing ₦1,000/month and ₦5,000/year plans unchanged.
- The learner purchase is a subscription/all-access plan, not a per-course purchase.
- An individual learner's subscription grants eligible public-catalog access only.
- An individual learner subscription neither pays a school's partnership fee nor grants access to another school's private courses.
- Keep existing one-time subscription/coupon behavior compatible; do not make a breaking change to existing learner entitlements as part of school billing.

### School plans

| Plan | Base term price | Included active students | Included teachers | Planned capabilities |
|---|---:|---:|---:|---|
| **School Basic** | ₦50,000 per term | 200 | 2 | School dashboard, student performance reporting, school notes/PDFs and assignments |
| **School Pro** | ₦120,000 per term | 500 | 10 | Basic capabilities plus full school-course authoring, modules, videos, notes, quizzes, class assignment, branding, and onboarding |

These are school charges, separate from individual learner subscriptions. A student's individual subscription does not reduce the school's bill.

#### Student add-on blocks

- The included student allowance is part of the school plan.
- Above that allowance, schools buy additional capacity in blocks of 50 active students for ₦5,000 per block per term.
- The first block covers up to 50 additional students; each further block adds another 50.
- The server calculates the price and quantity from the selected plan and requested capacity. Do not accept a client-supplied payment amount.
- A student may affiliate with a school without consuming paid capacity. Do not assign a school-learning seat beyond the active entitlement capacity; adding capacity requires verified payment or an authorized Learnpedia-admin grant.
- No teacher overage price has been agreed. Enforce the included teacher limit until a price and add-on policy are approved.

### Renewal, refund, and expiry

- Renewal is manual for now; do not enable automatic recurring billing.
- A paid school term lasts 90 days from payment. A renewal paid before the current term ends starts when the existing term ends; otherwise it starts at payment time.
- Show administrators upcoming expiry and renewal instructions. Automated reminders are not implemented yet.
- Provide schools a 14-calendar-day money-back guarantee from term activation. Record the request and refund outcome. Process refunds through the payment provider where available and ensure a refund revokes or adjusts the corresponding school entitlement.
- The base subscription and unused add-on blocks are eligible for a full refund within the guarantee period. If an add-on has already been used, support must review it under the published refund policy.
- A school that does not renew loses paid access at term end, subject to the 28-day private-course access grace period below.
- Do not suspend a school merely because an individual student's learner subscription ends.

### School and learner access rules

School access has distinct layers. A school code or invitation establishes an affiliation; it does not prove a paid entitlement or automatically grant a paid seat or course. School affiliation should remain available for community participation regardless of whether the school has subscribed.

| Requester/resource | Required access |
|---|---|
| School admin/teacher workspace | Active school membership with the required school role; paid/active school entitlement for plan-gated operations |
| School student dashboard and school-provided learning resources | Active student membership, active school term, an assigned student seat, and the relevant resource authorization |
| Basic notes, PDFs, and assignments | Active student membership, active school term, an assigned student seat, and the relevant school/class assignment |
| Pro private school course | Active school term, active membership, an assigned student seat, and an explicit roster grant for that course |
| Public Learnpedia course beyond its free module | The learner's own active public-course subscription; school membership alone does not unlock it |
| Another school's private course | No access unless that course's owning school explicitly grants it |

The school plan pays for school tools and school-owned learning resources. It does not set `profiles.has_active_subscription` for students and does not create a learner subscription. Do not fulfill a school purchase by enrolling the school administrator into public courses or marking that administrator's personal profile as subscribed.

If Learnpedia later sells a school-sponsored bundle of public courses, implement that as a distinct school/student entitlement with an explicit course scope and roster. Do not infer this entitlement from school membership or reuse the learner's personal subscription flag.

### Private-course access and archiving

- A school-created course belongs to exactly one owning school and remains outside the public catalog.
- Pro school staff explicitly assign courses to eligible classes/students. School affiliation is necessary but does not itself grant course access.
- Students may request access to published school courses. Only a school administrator may approve or decline; approval grants the course roster after rechecking the student's active school membership and assigned student seat. It does not allocate or charge for a seat. Staff may continue assigning roster/course targets directly.
- On student removal, school departure, or school-term expiry, begin a 28-calendar-day grace period for the affected private-course grants.
- During the grace period, the student may read course content and retain progress access. After the grace period, deny further student access but preserve progress records according to the retention policy.
- Removing one student must not unpublish or archive a course still available to other authorized students.
- If an entire school term expires, the school's private courses enter an archived/unavailable-to-students state after the 28-day grace period. Retain the course and its historical data for the school; renewal may reactivate it.
- Define and test what happens if a school admin explicitly archives a course before its term ends.

### School coupons

Schools need their own coupon redemption at school checkout. Coupon redemption must be separate from learner subscription coupon redemption.

- For the first version, Learnpedia administrators issue school coupons; a school admin can apply a code during checkout.
- School coupons currently apply to the base Basic or Pro plan; student add-on blocks remain full price.
- School coupon options are 60% or 100% off the base plan. A 100%-off plan invoice activates immediately without Paystack; add-on blocks, if selected, must still be paid.
- A coupon can be reused on separate invoices until its expiry or optional usage cap. Pending Paystack checkouts reserve a use; failed or verified-abandoned checkouts release it.
- A coupon may reduce the server-calculated invoice. The server validates it and computes the final price; the browser never supplies the amount or marks a payment successful.
- Coupon use is reserved against an invoice and becomes redeemed only after payment succeeds or an all-covered invoice activates. After one hour, the school admin can refresh the checkout; the server verifies its state with Paystack before releasing a failed/abandoned reservation.
- Reuse the payment provider and verified payment processing, not the learner coupon's subscription-activation function.

### Creator revenue and QA

Independent creators are separate from school teachers. School teachers are paid by their school; school courses do not participate in creator revenue sharing.

- Learnpedia owns quality review and publication approval for public independent-creator courses.
- Review originality/copyright, factual and curriculum quality, required lesson/quiz completeness, media/link functionality, and safety/privacy.
- Creators own their submitted content and provide corrections/updates. Learnpedia may unpublish a course that fails QA or violates policy.
- The proposed creator model is revenue share, not per-course student checkout: standard public subscriptions allocate 50% of net eligible revenue to a creator pool; a subscription attributed to a creator's link/code allocates 60% to that creator and 40% to Learnpedia.
- For standard subscriptions, use a transparent, auditable engagement allocation. Course-completion weighting is the recommended starting policy, but the metric and treatment of creator-attributed sales must be finalized before payouts.
- Payout is monthly on the 10th, with a ₦10,000 minimum; balances carry indefinitely. Refunds/chargebacks must be reflected in the ledger.
- Creator applications, QA workflow, attribution, revenue ledger, payout processing, and creator removal workflow are future work. Do not advertise creator earnings until these exist.

### Certificates

Certificate issuance is explicitly deferred. Keep [`COURSE_COMPLETION_CERTIFICATES_README.md`](./COURSE_COMPLETION_CERTIFICATES_README.md) as future planning only; do not include certificates as a current school or learner entitlement.

## Payment architecture for school checkout

For the first school billing release, reuse the existing student's **payment infrastructure** to avoid building a second Paystack integration:

- Reuse the Paystack provider, payment initialization pattern, signature verification, webhook delivery, reference/idempotency handling, and payment status conventions where compatible.
- Give school admins a separate school billing UI. Resolve the school from the authenticated admin's active school membership; never trust a browser-supplied school ID as proof of authority.
- Create school-specific invoice/payment records, or extend the payment record model with a clearly typed owner/resource (`learner` versus `school`). Store school ID, plan, term, included capacity, add-on quantity, coupon, expected amount, currency, provider reference, and status.
- Calculate plan price, add-on price, and coupon discount on the server. Never accept a client-provided amount.
- On a verified successful webhook, activate/extend the school's entitlement and its capacity. Do not update the payer's learner subscription profile or grant personal public-course access.
- A school payment must remain attributable to both the authenticated payer and the school/invoice being paid.
- Failed, duplicate, stale, refunded, or amount-mismatched webhooks must not activate or extend a school entitlement.
- Reuse existing manual-payment review infrastructure only if it can record school/invoice ownership and only grant school entitlements after authorized approval. Do not treat a student's manual payment as school payment.
- Keep learner checkout and learner coupons unchanged. Later, the payment domain can be generalized for organizations or self-serve custom pricing without mixing their entitlements into the first school release.

## Recommended next build

Build a shared, interactive learning-content experience for public Learnpedia courses and school courses. Keep school access enforcement, content authoring, downloads, and the course player connected, while keeping organization workspaces, creator payouts, and certificates deferred.

### Step 0 — Verify applied migrations and billing deployment

1. ✅ The user reports that the prerequisite [`20261203000000_school_entitlements_and_capacity.sql`](./supabase/migrations/20261203000000_school_entitlements_and_capacity.sql) and billing migration [`20261203190000_school_billing_and_coupons.sql`](./supabase/migrations/20261203190000_school_billing_and_coupons.sql) have been applied.
2. Confirm the entitlement/invoice/coupon tables, server-only function grants, and updated join/invitation RPCs are present. No application code automatically applies these SQL migrations.
3. Verify quote, checkout, webhook, coupon activation, and renewal behavior against that database before enabling school checkout broadly.

**Exit condition:** both migrations and the deployed application version agree, and the school billing path has been verified against the intended database.

### Step 1 — School entitlement and paid-seat foundation (implemented in code)

The initial implementation now includes:

- ✅ A typed plan catalog for Basic/Pro prices and included student/teacher capacity.
- ✅ A term-scoped entitlement history table with student add-on blocks and grant/revocation audit fields.
- ✅ Super-admin manual entitlement grants for administrative overrides.
- ✅ Separate paid student/teacher seat assignments, assigned only to active matching school members.
- ✅ Transactional seat-capacity enforcement; school affiliations remain independent of paid seats so social participation need not be subscription-gated.
- ✅ Automatic seat revocation when the corresponding school membership ends or changes role.
- ✅ Entitlement checks for school member listing and performance reporting.

The payment path is not a full billing lifecycle: school bank transfers, refund requests/provider refund initiation, automated expiry reminders, and production database verification remain outstanding. Keep student checkout and learner subscription entitlements unchanged.

Private-course listing, authoring, course/module editing, student and class roster management, archive/restore, and roster-authorized viewing are implemented for School Pro through server APIs. Basic/Pro resource publishing supports text notes or assignment instructions and private PDF attachments up to 3 MB, assigned to individual students, classes, or both. PDFs are stored in a private bucket and served through 60-second signed URLs after server authorization. Resource editing and file replacement are not included yet. School course video URLs are supplied by staff and are not transformed into protected assets; do not use public links for confidential materials. School administrator account limits are also not modeled yet; the original Basic proposal includes one admin account, and the Pro allowance still needs confirmation.

**Exit condition:** an approved but unentitled school can maintain school affiliations for community use, but cannot receive paid student/teacher seats or use paid school reporting; an active entitlement permits seats only within its plan capacity.

### Step 2 — School checkout and coupons (implemented in code; migration reported applied)

1. ✅ School admins can select a plan and add-on blocks, apply a coupon, preview server-calculated totals, and continue through Paystack.
2. ✅ School invoices are school-owned; the payer's learner subscription and course access are not changed.
3. ✅ Signed Paystack webhook fulfillment is idempotent and grants only the school's 90-day entitlement. Zero-due 100% coupon invoices activate without opening Paystack.
4. ✅ Super admins can create/deactivate school coupons with a discount percentage, optional expiry, and optional usage cap.
5. ✅ Failed/abandoned Paystack reservations can be released after server-side transaction verification. Failed checkout initialization releases the reservation.
6. Verify Paystack checkout, duplicate webhooks, wrong amount/currency, coupon usage limits, 60% and 100% discounts, add-on pricing, retries, and 90-day renewals against the intended database.

**Still needed for full school billing:** bank-transfer submission/review, initiating refunds and supporting the 14-day guarantee, and reminder notifications. Do not treat those capabilities as implemented.

**Exit condition:** after migrations are applied and verified, a school can pay for a term and/or 50-student blocks; a verified payment or all-covered coupon activates only that school's matching entitlement.

### Step 3 — Interactive learning and school access (implemented in code; assessment migration pending)

Use one reusable lesson-content format and player for public Learnpedia courses and school courses. Both public and School Pro lesson editors support optional YouTube videos inserted inline with Markdown text; existing separately stored video links remain visible after the lesson. Inline video playback is online-only. The public-course interaction flow and School Pro private-course flow, including progress tracking and quizzes, are implemented in code. Basic/Pro school resources support individual and class-wide targeting.

1. ✅ Typed reveal and flashcard blocks are stored separately from legacy Markdown; existing module content remains unchanged.
2. ✅ The public course editor and Word importer can create reveal explanations and flashcards; existing `.docx` headings and documents remain supported.
3. ✅ Public and School Pro course viewers share the same reveal/card components and print-to-PDF sheet.
4. ✅ School Pro staff can create private module/lesson courses and assign them to individually eligible students, active classes, or both. Class-derived grants follow active class membership and retain the 28-day read grace period after class removal/archive or class-target removal. Server endpoints check active school, Pro entitlement, staff role/seat, student membership/seat, and course grants; courses do not appear in the public catalog.
5. ✅ Student removal or seat revocation starts a 28-day read grace period. Archiving a course starts the same read-only grace period for its roster. School-term expiry also allows the agreed grace window.
6. ✅ Basic and Pro school staff can publish text notes, PDF materials, and assignments with an optional due date to selected eligible students. Student access requires an active school membership, school entitlement, and student seat. PDF files are private and downloaded through short-lived, authorized URLs.
7. ✅ School classes are scoped to a school and academic year. Students may belong to multiple classes. Staff can create/archive/restore classes and reconcile rosters; only eligible students with active seats can be added.
8. ✅ Class management supports individual and CSV-based roster selection. Students can select an active class in School learning or submit an optional request code. A school administrator creates request codes from the visible class list and reviews pending requests. Approval requires an active student membership and seat. Apply [`20261206000000_school_class_join_requests.sql`](./supabase/migrations/20261206000000_school_class_join_requests.sql) and [`20261206010000_school_class_requests_by_id.sql`](./supabase/migrations/20261206010000_school_class_requests_by_id.sql) before using this flow.
8. ✅ Basic/Pro resource publishing supports targeting individual students and/or active classes. Class-target access changes dynamically with the student's active class membership, class status, school entitlement, and student seat.
9. ✅ School Pro course details/modules can be edited; modules and their lesson trees can be deleted; staff can change the roster and archive/restore courses. Removed students retain a 28-day read grace period. Public modules already support editing and now support deletion.
10. ✅ School Pro staff can author, revise, and archive lesson quizzes and review assigned-student progress. New and updated quizzes require at least five questions; scoring happens server-side and answers stay private until submission. Passing a published quiz unlocks all later lessons. Quizless lessons remain accessible, and the learner-facing manual completion button has been removed.
11. ✅ Grace access is read-only: students may view lessons and their history but cannot submit quiz attempts or record new completions without active School Pro course access.
12. Apply and verify `20261203250000_school_pro_course_progress_and_quizzes.sql` and `20261207110000_school_private_course_quiz_progression.sql` before deploying these assessment flows.
13. ✅ Keep public-course subscriptions independent: joining a school or paying a school invoice does not change learner subscription state.

**Exit condition:** after applying both assessment migrations, School Pro quiz answers remain hidden until server grading; the current quiz revision must be passed before later lessons can be selected or their quiz attempted; quizless lessons remain available; student and staff progress reflects persisted records; grace-period access is read-only; and class/roster access, older Word uploads, and print exports retain their existing behavior.

### Step 4 — Complete school operations

- ✅ Paid student/teacher seat usage is displayed and capacity limits are enforced in school administration. Teacher add-on pricing remains undecided.
- Confirm school-admin account limits for Basic and Pro, then enforce them without restricting free school affiliation or Strings participation.
- Add school verification, invitation email delivery, resend/revoke, and verified roster enrollment.
- Add auditable history for approvals, payments/coupons/refunds, capacity changes, staff and student rosters, course grants, and consent.
- Complete guardian/age-appropriate consent decisions before broad use with minors.
- Build external exam import as a separate source with validation, preview, error reporting, correction, and audit history.
- Add school-specific performance policies and reports without exposing one school's records to another.

### Step 5 — Later products

- Organization workspaces and billing, only after requirements are approved separately.
- Public creator applications, QA, subscription revenue allocation, referral attribution, ledger, and payouts.
- Certificates.
- School/group community publishing and moderation.

## Testing and launch requirements

Before production launch, test:

- Approved but unpaid school cannot access paid tools or student resources.
- Valid checkout enables only the paid school plan and term.
- A learner's personal subscription does not change school billing or private-course access.
- A school payment does not set the school admin's or students' `has_active_subscription`.
- Coupon scope, expiry, usage limits, retries, refunds, and final invoice amounts.
- Legacy and interactive DOCX imports, learner rendering, accessible card/reveal controls, and authorized PDF/print downloads.
- Student and teacher limits, add-on capacity, concurrent admission, and failed/duplicate payment handling.
- Multi-school learners, course rosters, student removal, school departure, term expiry, the 28-day grace period, and course archive/reactivation.
- Direct API/media requests and cross-school IDs are denied when unauthorized.
- Consent and performance report visibility remains school-specific.

Keep schema changes in reviewed migrations with a rollback/backfill plan. The API uses a Supabase service-role client, so server authorization checks are required even when database RLS is enabled. Re-test tenant boundaries whenever a feature adds school resources.

## Explicitly deferred or unresolved

- Whether school plans should also sponsor access to selected public Learnpedia courses. The initial recommendation is **no**: school fees cover school tools and school-owned resources; individual subscriptions continue to govern public-catalog access.
- How to process school bank transfers and refund requests, including the 14-day school guarantee.
- Teacher overage price and add-on policy.
- Detailed refund handling for used add-on blocks and payment-provider fees.
- Historical school-report access after a learner leaves, guardian authorization for minors, and data-retention periods.
- Exact creator engagement metric, attribution windows, and chargeback allocation.
- Organization pricing, workspace, user limits, and entitlements.
- Certificate rules and implementation.
