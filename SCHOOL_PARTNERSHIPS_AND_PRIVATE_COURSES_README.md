# Learnpedia School Partnerships and Private Courses

**Status:** Tier 2 identity, affiliation, and consent-gated Learnpedia performance reporting implemented; other Tier 2 features, Tier 3, and pricing remain planned.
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

The current invitation flow creates a link for manual sharing; it does not send email. Verified roster enrollment, school posts, external exam imports, paid partnership lifecycle, and Tier 3 private courses are future phases. Apply both school migrations before deploying these APIs. The implemented consent flow follows the selected student self-consent rule; guardian authorization is not implemented.

## Product model

Learnpedia has two related but separate offerings:

1. **Learner subscriptions** give an individual access to eligible public Learnpedia courses under the learner's subscription plan.
2. **School partnerships** give a school a workspace and school-specific capabilities according to its partnership tier.

A school partnership does not buy or transfer ownership of student accounts, and it does not automatically pay for students' learner subscriptions. A student's account and learning history belong to the student and can be associated with more than one school.

## Partnership tiers

| Tier | School capabilities | Student experience |
|---|---|---|
| **Tier 1 — Standard Learnpedia access** | No dedicated school profile, school workspace, school performance dashboard, or school-partner posting features. This is not a paid school partnership. | Individuals can use Learnpedia's normal learner experience and public community features. Access to subscription-gated public courses requires the student's own eligible learner subscription. |
| **Tier 2 — Learning Partner** | Verified school profile and workspace; authorized school representatives can publish as the school; view performance for students associated with that school; process scores from Learnpedia tests and assignments; import external exam results separately. | Students retain personal accounts. School affiliation does not grant a learner subscription or access to subscription-gated public courses. |
| **Tier 3 — Learning Partner + School Courses** | Everything in Tier 2, plus creation and management of courses exclusive to that school and its authorized students. | A student may see and access a Tier 3 course only when the owning school has added that student to the course's authorized roster. A subscription, affiliation with another school, or public-catalog enrollment does not grant access. |

Partnership pricing is intended to be a **flat annual fee**, not a per-student or per-seat charge. Exact amounts and whether Tier 2 and Tier 3 have different flat annual prices are not yet decided. A Tier 1 learner account is separate from school partnership pricing.

## School affiliation and personal accounts

- Each learner has one personal Learnpedia account and may be affiliated with multiple schools at the same time.
- A school affiliation can be established through an invitation, a school code, or a verified roster process.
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

These are sequencing recommendations for the remaining work.

### Phase 0 — Product, policy, and data design

- Define school verification, school-admin roles, staff membership, invitations, codes, roster verification, and affiliation removal.
- Confirm student/guardian consent, age-appropriate privacy, school reporting scope, record retention, and audit requirements.
- Decide whether Tier 2 and Tier 3 have different flat annual fees, renewal/grace-period behavior, and what happens to school data and private courses after non-renewal.
- Decide the policies for removing a student from a school/course, historical reports, exports, and course progress retention.
- Specify spreadsheet formats and validation rules for external exam results.

### Phase 1 — School identity and affiliation (foundation implemented)

- Implemented: create Tier 2 workspaces through admin approval and retain school application review state.
- Implemented: school-scoped administrator/staff membership and student affiliations without replacing personal accounts.
- Implemented: invitation and school-code enrollment paths, plus leaving/removal. Verified-roster enrollment and a durable audit trail remain outstanding.
- Continue: add and test remaining school-data boundaries as reporting, posts, and private-course features are introduced.

### Phase 2 — Tier 2 partner operations (in progress)

- Add plan entitlements for school profiles, official school posts, performance reporting, and result processing.
- Implemented: consent-gated reporting for platform quizzes, completed CBT tests, and project submission statuses.
- Remaining: plan entitlements, official school posts, and a separate validated workflow for external exam uploads.
- Add school-scoped feed audiences and posting permissions, along with moderation and reporting safeguards.

### Phase 3 — Tier 3 private courses (not yet implemented)

- Add school ownership to courses and school-specific course management.
- Add explicit authorized course rosters and server-enforced access checks for catalogs, course pages, lessons, media, progress, and enrollment.
- Add the separate School courses destination and optionally a limited home-page preview.
- Test boundary cases: subscribed students from another school, students affiliated with multiple schools, removed students, expired partnerships, and direct API requests.

### Phase 4 — Pricing, operations, and scale

- Launch with the agreed flat annual partner pricing once amounts and renewal rules are set.
- Monitor school and learner activity, database and media usage, support load, and backup/recovery needs.
- Revisit infrastructure costs using measured traffic and storage rather than student counts alone.

## Architecture considerations for this repository

The current application uses React/Vite, an Express API deployed through Vercel, and Supabase Auth/Postgres. This feature is a substantial multi-tenant product capability, not just a pricing-page or profile addition.

Before multi-school launch:

- Introduce explicit school, school-membership, school-plan/entitlement, post-audience, result-import, and private-course roster concepts.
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
