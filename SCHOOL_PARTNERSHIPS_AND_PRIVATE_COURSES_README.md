# Learnpedia School Partnerships and Private Courses

**Status:** School identity, affiliations, and consent-gated platform performance reporting are implemented in code. They have not yet been validated against a staging Supabase project; the school migrations have not been applied to any database. Remaining Tier 2 features, Tier 3, and partnership billing are planned.

**Scope:** School partnership tiers, school affiliation, community post audiences, student performance reporting, and school-exclusive courses.

This README consolidates decisions from product discussions and distinguishes the current foundation from planned capabilities.

## Implementation status

The current implementation provides:

- Admin approval of school partnership applications into active Tier 2 school workspaces. The applicant contact must already have a Learnpedia account; approval grants a school-scoped administrator role without changing the personal account role.
- Multiple simultaneous school affiliations for one personal account.
- School-scoped student join codes and email-bound invitation links for school administrators, teachers, and students. Codes and invitations expire; issuing a new code replaces the previous active code.
- Leaving or removing an affiliation without deleting the personal account or learning history.
- Server-side membership/role checks for the school workspace APIs, with direct client database access to school tables revoked.
- Per-school student self-consent for sharing past and future Learnpedia quiz scores, completed CBT scores, and project titles/statuses with school administrators. Project links and descriptions are excluded.
- Consent-filtered school performance reports, paged at 50 results per assessment category with an explicit load-more action. Withdrawal stops future access; leaving or removal revokes consent automatically. Information already viewed by school staff cannot be retracted.

The school application approval flow does not yet include a formal school-document verification process. Invitations create links for manual sharing and do not send email. Verified roster enrollment, school posts, external exam imports, paid partnership lifecycle, and Tier 3 private courses are future phases. The code is on `main`, but the school migrations still need to be applied and tested in staging before production use. A follow-up migration corrects the school-approval RPC's invalid role-enum comparison; apply it to databases that already ran the original school migration. The implemented consent flow follows the selected student self-consent rule; guardian authorization is not implemented.

## Product model

Learnpedia has two related but separate offerings:

1. **Learner subscriptions** give an individual access to eligible public Learnpedia courses under the learner's subscription plan.
2. **School partnerships** give a school a workspace and school-specific capabilities according to its partnership tier.

A school partnership does not buy or transfer ownership of student accounts, and it does not automatically pay for students' learner subscriptions. A student's account and learning history belong to the student and can be associated with more than one school.

## Partnership tiers

These are the target product capabilities; they should not be read as a claim that every capability is currently available.

| Tier | School capabilities | Student experience |
|---|---|---|
| **Tier 1 — Standard Learnpedia access** | No dedicated school profile, school workspace, school performance dashboard, or school-partner posting features. This is not a paid school partnership. | Individuals can use Learnpedia's normal learner experience and public community features. Access to subscription-gated public courses requires the student's own eligible learner subscription. |
| **Tier 2 — Learning Partner** | Verified school profile and workspace; authorized school representatives can publish as the school; view performance for students associated with that school; process scores from Learnpedia tests and assignments; import external exam results separately. | Students retain personal accounts. School affiliation does not grant a learner subscription or access to subscription-gated public courses. |
| **Tier 3 — Learning Partner + School Courses** | Everything in Tier 2, plus creation and management of courses exclusive to that school and its authorized students. | A student may see and access a Tier 3 course only when the owning school has added that student to the course's authorized roster. A subscription, affiliation with another school, or public-catalog enrollment does not grant access. |

Partnership pricing is intended to be a **flat annual fee**, not a per-student or per-seat charge. Exact amounts and whether Tier 2 and Tier 3 have different flat annual prices are not yet decided. A Tier 1 learner account is separate from school partnership pricing.

## School affiliation and personal accounts

- Each learner has one personal Learnpedia account and may be affiliated with multiple schools at the same time.
- Currently implemented affiliation methods are an invitation link or school code. Verified-roster enrollment is still planned.
- The product must verify that the person adding a learner is authorized to act for the school.
- A learner can leave a school or change affiliations without losing their Learnpedia account, subscriptions, course history, progress, quiz attempts, or other personal learning records.
- Affiliation is not itself course enrollment or authorization for every school resource. In particular, Tier 3 course access requires a separate school-managed course roster grant.
- School access to a learner's performance is limited to that school's active student members who have explicitly consented. The initial flow uses student self-consent; guardian authorization and age-appropriate privacy policy still need review before broad release.

## Community feed and post audiences

The intended community experience is a scrollable feed containing posts from individuals and schools. The author chooses the audience when creating a post:

- **Public:** available to the public community.
- **A school:** available to a school the author belongs to or is authorized to represent.
- **A group:** available to a group the author belongs to or is authorized to post in.

Individuals post as themselves. Only an authorized school representative posts as the school's official profile. A user must not be able to select a school or group merely by knowing its name or identifier; membership and posting permission must be checked on the server for reads and writes.

School performance reports and private course content are not feed posts. Keep them in their own permission-checked areas. Define reporting, moderation, blocking, and age-appropriate safeguards before enabling user-generated posts broadly, especially for school audiences that include minors.

## School-exclusive courses

Tier 3 courses are a separate product from public Learnpedia courses:

- A school-created course belongs to exactly one owning school and is not part of the public course catalog.
- Put school courses in a distinct **School courses** area. The learning home may show a small number of the learner's available school courses with a **See all** link; showing a few cards is optional presentation, not a change to access rules.
- Do not reveal private course content or another school's private course listings to users who are not authorized for them.
- The owning school explicitly adds eligible students to each course's authorized roster. School affiliation is a prerequisite for eligibility, not an automatic grant to every course.
- A learner's public-course subscription never unlocks a Tier 3 course from a different school. The learner needs a grant from that course's owning school.
- Course APIs, search results, lesson content, media URLs, and enrollment endpoints must all enforce the same school/course authorization. Hiding a card in the UI is not access control.
- Define what happens when the school removes a learner from a course or the learner leaves the school. The recommended default is to revoke future access while retaining the learner's personal historical progress, subject to the school's legitimate reporting and retention needs.

## Results and performance

Tier 2 school reporting should distinguish two sources of assessment data:

1. **Learnpedia results:** scores and progress produced by tests and assignments on the platform. These can be reported from platform records for the school's authorized students.
2. **External exam results:** scores from exams taken or graded outside Learnpedia. These are uploaded separately, initially through a structured spreadsheet/CSV workflow with preview, validation, and an error report before saving.

Do not silently merge external exam scores with platform-generated results. Each result should identify its source, assessment, date/term, score scale, and uploader. Define who may upload, correct, review, export, and retain results. Before release, decide how to handle duplicate imports, corrected results, missing students, and historical school access after a learner leaves.

## Subscription and access rules

- A student's annual learner subscription is for eligible public Learnpedia courses; it is independent of school affiliation and partnership fees.
- A school partnership fee pays for the school's partner capabilities, not individual learner subscriptions, unless a future school-sponsored learner-license option is explicitly introduced.
- Public course enrollment, public course subscription access, school affiliation, and a Tier 3 private-course roster grant are distinct concepts. Do not treat one as a substitute for another.
- A Tier 3 course remains exclusive to its owning school even when a learner has a platform subscription or belongs to another partner school.

## Recommended implementation sequence

The foundation and the first reporting feature are implemented in code. The following work remains, in priority order.

### 1. Validate the existing foundation in staging — before production use

- Create a dedicated staging Supabase project, configure the local app to use it, and create the test accounts in [`LOCAL_TEST_ACCOUNTS.md`](./LOCAL_TEST_ACCOUNTS.md). No staging project or test accounts have been set up yet.
- Apply the existing-project migrations in order: school partnerships/memberships, then school performance reporting. The fresh-project path is documented in [`supabase/README.md`](./supabase/README.md).
- Exercise the real Supabase RPCs, triggers, RLS/service-role grants, consent lifecycle, and report pagination. Current automated tests use `MemStorage`; they do not prove the SQL migrations or production Supabase authorization work.
- Run browser-based positive and negative checks with at least two schools: invitation email-address binding, expired/replaced join codes, multiple affiliations, leave/removal, non-member access denial, per-school consent, consent withdrawal, and report visibility.
- Only after staging passes, apply the migrations to the intended production database. Do not treat pushing the application code as applying database changes.

### 2. Close school onboarding, privacy, and operations gaps

- Define and implement how Learnpedia verifies a school and confirms that its representatives are authorized. Admin approval currently creates an active school workspace but is not a complete document-verification workflow.
- Add email delivery for school invitations, with delivery status and resend/revoke handling; invitations currently require the administrator to share the generated link manually.
- Decide and implement verified-roster enrollment; it is not available yet.
- Add an auditable history for school approvals, role changes, invitations, join-code lifecycle, membership changes, result imports, and consent events.
- Decide whether guardian authorization is required for minors, and define age-appropriate consent, staff access limits, data retention, correction/export, and historical access policies before broad school use.

### 3. Complete Tier 2 partner operations

- Build official school profiles and school-authored posts, plus server-enforced public/school/group feed audiences, moderation, blocking, and reporting safeguards.
- Add a validated external-results import workflow (CSV/spreadsheet preview, row-level errors, duplicate detection, correction/review, source/scale/term metadata, and export controls). External results must remain distinguishable from Learnpedia quiz, CBT, and project records.
- Implement the agreed flat annual partnership pricing after deciding Tier 2/Tier 3 price differences, payment, renewal, grace period, cancellation, downgrade/suspension, and data handling after expiry.
- Connect partnership status to entitlements. Approval currently creates an active Tier 2 workspace; paid lifecycle and entitlement enforcement are not implemented.
- Refine performance reporting policy: who can see individual results, audit access, record retention, and whether/when guardian consent is needed. The current report only includes platform quiz scores, completed CBT scores, and project titles/statuses for active students who consented.

### 4. Build Tier 3 school-exclusive courses

- Add school ownership to courses and school-scoped course management without changing public-course behavior.
- Add explicit course rosters and enforce authorization in listings, search, APIs, lessons, media, enrollment, and progress—not only in the UI.
- Add a distinct **School courses** area; a small home-page preview is optional and must not reveal unauthorized courses.
- Define access and historical-progress behavior when a learner is removed from a course, leaves a school, or the partnership expires.
- Test cross-school and subscription boundaries, multi-school learners, removed members, expired partnerships, and direct API requests.

### 5. Prepare for launch and scale

- Complete staging and production migration runbooks, backups/rollback plans, support ownership, monitoring, and incident handling.
- Re-test school boundaries after each feature that adds posts, imports, or private courses; the server uses a service-role Supabase client, so server authorization checks are essential.
- Measure school usage and report-query load, then set operational limits and revisit infrastructure costs using measured traffic.

## Architecture considerations for this repository

The current application uses React/Vite, an Express API deployed through Vercel, and Supabase Auth/Postgres. This feature is a substantial multi-tenant product capability, not just a pricing-page or profile addition.

Before multi-school launch:

- School and school-membership concepts, school application approval, invitation/code affiliation, and consented performance reporting are implemented. School plans/entitlements, post audiences, external-result imports, and private-course rosters are not.
- Decide whether school ownership belongs directly on course records or through a dedicated school-course relationship; preserve existing public-course behavior.
- Enforce tenant and role authorization on every API operation. The server currently uses a Supabase service-role client for data access, so database RLS alone does not protect API calls made with that client; server authorization remains mandatory.
- Use database constraints and indexes for school membership and course grants, and audit high-impact actions such as roster changes, result imports, and staff role changes.
- Keep personal account IDs stable as school affiliations are added, removed, or changed.
- Deliver schema changes as reviewed migrations with a backfill plan; test with multiple schools and adversarial cross-school access attempts before production rollout.
- Avoid a platform migration solely to implement this product. First build the authorization model and measure actual operating costs on the current stack.

## Explicitly not decided

- Exact annual fee amounts, and whether Tier 2 and Tier 3 have different flat fees.
- Partnership renewal, grace period, downgrade, cancellation, and data-export behavior.
- Whether guardian authorization is required for minors in addition to the implemented student self-consent.
- School staff roles and limits on who can see individual versus aggregate performance.
- External-result CSV columns, grading scales, duplicate handling, and correction workflow.
- Moderation ownership and the detailed visibility rules for school/group posts.
- Whether schools may sponsor learner subscriptions in a future offering.
- Whether home-page school-course previews are shown to everyone affiliated with the school or only to students with a course roster grant. The access rule remains strict either way.
