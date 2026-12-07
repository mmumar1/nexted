# Learnpedia Arena, AI Learning, Gems, and Virtual Labs

**Status:** Product direction and implementation brief; proposed features are not implemented unless explicitly marked as existing context below.
**Purpose:** Preserve the agreed concept, identify users and value propositions, and provide enough product, safety, and technical direction to start discovery or implementation without reconstructing the conversation.

## Product vision

Build a connected set of learning experiences around a simple loop:

1. **Learn** through courses, an AI Explainer, and interactive Virtual Labs.
2. **Practise** individually or with a team.
3. **Show progress** through learning milestones and Gems.
4. **Compete and celebrate** in Learnpedia Olympics, with a 3D Arena as its signature visual setting.
5. **Watch together** through audience seating, reactions, and shoutouts.

These are related capabilities, not a requirement to launch one large bundle. The Arena is the proposed flagship community experience. AI Explainer and one carefully scoped Virtual Lab can be developed and validated as separate learning tracks.

## Current product context

The repository already includes courses, course quizzes, CBT practice, school partnerships and private courses, school classes and resources, learner events, in-app notifications, and subscriptions. Those features are not the same as the proposed Arena, tournament, AI, Gems, or Virtual Labs experiences.

- [Events and CBT implementation](./EVENTS_AND_CBT_IMPLEMENTATION.md) documents current events and CBT capabilities. CBT practice is not a real-time team tournament.
- [School partnerships and private courses](./SCHOOL_PARTNERSHIPS_AND_PRIVATE_COURSES_README.md) documents current school workspaces and school-owned learning.
- [Feature priorities](./FEATURE_PRIORITIES.md) tracks existing work and separates delivered features from candidates.

Before implementation, verify each capability against the live environment and applied database migrations. Do not describe a proposed capability as available merely because it appears in this brief.

## Audiences and value propositions

These are positioning hypotheses to validate with learners, families, educators, and partners. They are not claims of proven learning outcomes.

| Audience | Need or motivation | Potential Learnpedia value | Relevant experiences |
|---|---|---|---|
| Students in secondary school | Understand school topics, practise consistently, and feel part of a team | Level-appropriate explanations, interactive STEM practice, team quizzes, and recognition for effort | AI Explainer, Virtual Labs, Gems, friendly quizzes, school divisions and tournaments |
| University learners | Strengthen subject knowledge and apply concepts | Explanations and simulations that complement study, plus open competitions with peers | AI Explainer, Virtual Labs, open teams and tournaments |
| Professional and lifelong learners | Build useful knowledge and practise flexibly | On-demand explanation, practical simulations where relevant, and open competition | AI Explainer, applicable Virtual Labs, Gems, open divisions |
| Schools | Reinforce classroom learning and build school identity | Teacher-led teams, class-aligned competitions, school representation, and potential event visibility | School teams, verified school divisions, practice events, school learning resources |
| Teachers and coaches | Motivate students and identify topics for further teaching | Create or coach teams, prepare them with practice, and review useful competition insights | Team management, practice quizzes, class-aligned events, post-event reports |
| Parents and guardians | Encourage learning and celebrate participation | Watch events, reserve seats, and receive appropriate progress information with learner consent and suitable guardian controls | Spectator experience, paid seat reservations, reactions and shoutouts, consent-based progress sharing |
| Individual learners | Participate without belonging to a partner school | Create teams and compete in eligible open divisions, or join level-based divisions when eligibility is met | Team creation, friendlies, open competitions, spectator access |
| Organizations and sponsors | Support visible learning initiatives and reach relevant communities | Sponsor a subject challenge, tournament, prizes, or a Virtual Lab pilot with clear event attribution | Sponsored events, approved prizes, lab sponsorship and impact summaries |
| Independent educators and creators | Reach learners and contribute trusted subject material | Potentially provide reviewed learning content or question sets and participate as subject experts | Public courses, approved practice material, future event partnerships |

### Messaging hypotheses

- **Students:** Practise what you are learning, understand difficult topics, and compete with a team.
- **Schools:** Turn classroom learning into structured practice and friendly inter-school competition.
- **Teachers:** Help students prepare together and use results to guide the next lesson.
- **Parents:** Follow and celebrate learning participation in a safe, age-appropriate way.
- **Individuals:** Learn and compete beyond your school or classroom.
- **Organizations:** Support visible learning activities through sponsored challenges and events.
- **Educators and creators:** Share trusted learning material and help learners practise.

Test these messages with representative users before using them as public performance claims.

## Learnpedia Olympics and the Arena

### Product shape

Learnpedia Olympics is the competition and live-event system. **Learnpedia Arena** is the proposed live quiz and spectator experience, with a 3D scene as its visual identity.

The 3D environment should create atmosphere, not obstruct learning. Questions, answer choices, timers, team scores, and host controls remain clear, high-contrast interface elements. Participants and spectators can join an event in different roles and receive a synchronized view of the same official game state.

### Teams and participation

Confirmed product direction:

- Any account holder can create a team. Creating a team does not automatically make it eligible for every competition.
- Competition divisions have a declared level, such as secondary school. Players must have been in a class at the level of the competition to enter that division.
- A teacher or school may create and manage teams representing their learners.
- Individual-created teams may enter a suitable division if their roster meets that division's level requirements.
- A school-representing category may require school affiliation or verification; ordinary team creation should not.

The precise evidence for a learner's current or prior class level, how long that evidence remains valid, and who can verify it are open decisions. Establish a privacy-preserving verification process before enforcing high-stakes or prize-bearing eligibility.

### Competition formats

Keep practice and official competition distinct:

- **Friendly:** Practice or social competition with lightweight setup. It is not presented as an official ranking or championship result.
- **Official round robin:** Each eligible team plays every other team in its group or division. Define standings and tie-breakers before the event is published.
- **Official Champions League-style:** A group stage followed by knockout rounds. It is a separate format, not another name for round robin.

Official competitions require published rules, eligibility review, scoring policy, scheduling, tie-breakers, withdrawal/no-show handling, result correction/appeals, and an audit trail. These requirements should be settled before results affect titles, prizes, or public rankings.

### Participant experience

The initial player flow should support:

1. Browse a friendly or official event and read its division, format, eligibility, timing, and rules.
2. Create a team or join an existing eligible team.
3. Submit the roster for eligibility checks and, where required, school verification.
4. Practise together or enter a scheduled competition.
5. Join the Arena as a player, complete a connection/readiness check, and play synchronized rounds.
6. See scores and results appropriate to the event's published rules.
7. Review topic-level practice guidance after the event, without exposing other learners' private learning records.

### Spectator experience and paid seats

Confirmed product direction:

- Parents and guardians may watch, and other members of the public may also watch where an event's audience policy permits.
- Spectators reserve seats and those reservations are paid.
- Spectators do not communicate directly with players.
- Spectators may send emojis and shoutouts.

Seat inventory, price, booking windows, payment provider, cancellation/refund policy, waitlists, transferability, and free or invited seats remain to be decided. A reservation must not be sold until seat availability and payment are safely synchronized.

Shoutouts and emoji reactions require rate limits, moderation/reporting, appropriate audience controls, and clear boundaries that prevent direct player contact. Decide whether shoutouts are pre-moderated, filtered before display, or reviewed during the event. Do not expose a minor's private contact details or location through audience interactions.

Camera and microphone access are not confirmed requirements. Recommended starting point: no audience camera/microphone in the first public release. If introduced later for a defined participant role, make permissions explicit, off by default, revocable, and subject to moderation, privacy, and minor-safeguarding review.

### 3D Arena UI principles

- Keep question text, answers, timer, scores, and accessibility controls in reliable 2D UI layers.
- Provide a 2D or reduced-motion fallback and maintain readable keyboard, touch, and screen-reader access.
- Target mobile devices and lower-powered hardware; load the 3D scene progressively and avoid making a powerful GPU a condition of participation.
- Use representative avatars or team marks rather than requiring face video.
- Keep player controls separate from spectator controls; spectators cannot affect answers, timing, or scoring.
- Show event state clearly: lobby, readiness, live question, answer locked, result, break, and finished.
- Avoid visual effects that obscure questions or produce distracting motion; respect reduced-motion settings.

### Game integrity and real-time reliability

The server is authoritative for event membership, question release, answer deadlines, scoring, round advancement, tournament standings, and final results. Clients render the current event state but cannot submit scores or extend deadlines.

Design for:

- A single, versioned event-state model and authoritative event clock.
- Idempotent answer submissions, scoring, payment callbacks, and event transitions.
- Reconnect and recovery behavior that does not give a team extra answer time.
- Clear handling of disconnects, late joins, host loss, duplicate requests, and service interruption.
- Rate limiting and abuse detection for team creation, answer submission, reservations, reactions, and shoutouts.
- Auditable changes to official questions, rosters, rules, scores, and tournament results.

Do not select a real-time transport or provider before measuring expected concurrent players, spectators, event regions, latency tolerance, operating cost, and current platform constraints.

## AI-powered learning and gamification

### AI Explainer

Purpose: help a learner understand a concept or a step in a problem, not replace the course or present unverified answers as authoritative.

Recommended product behavior:

- Let the learner ask about a lesson, concept, or worked step.
- Prefer explanations grounded in Learnpedia course material or an approved knowledge source; show the source when available.
- Offer simpler explanations, examples, and guided follow-up questions.
- State uncertainty and encourage checking course material or asking a teacher when the answer is unsupported.
- Avoid revealing assessment answers where that would undermine an active quiz or competition.
- Provide a way to report an unhelpful or unsafe response.
- Apply age-appropriate safeguards, data minimization, rate limits, and clear disclosure that responses are AI-generated.

Provider, model, grounding method, supported subjects/languages, usage limits, costs, and whether prompts are retained are implementation decisions. Do not send sensitive student records to an AI provider unless the data flow, contracts, consent, and retention are approved.

### AI-powered gamification

Use AI, if useful, to personalize practice suggestions, select suitable challenges, or help explain progress. Do not use opaque AI decisions to determine official competition eligibility, answers, scores, prizes, or disciplinary outcomes.

Begin with explainable rules-based achievements and practice recommendations. Add personalization only when there is a clear learner benefit, data policy, evaluation method, and human override.

### Gems: “Complete study, get Gems”

Gems are a proposed recognition/reward for completing meaningful study activity. They are not implemented.

Recommended early principles:

- Reward effort and learning behaviors such as completing lessons, practising, reviewing mistakes, or making progress over time.
- Define eligibility, award timing, caps, reversals, expiry, and abuse prevention before implementation.
- Keep Gems non-transferable and non-purchasable at first; do not make them buy competitive advantage.
- Do not award Gems merely for repeated low-effort actions, time-on-page, or winning alone.
- Make the reason for an award visible to the learner.
- Provide age-appropriate controls and consider whether a parent/guardian needs visibility.

Whether Gems are only a progress badge, unlock cosmetic items, or later have another use is unresolved. Do not imply monetary value or promise redemption until a policy is approved.

## Virtual Labs

Purpose: let learners explore STEM concepts through interactive experiments and models, complementing lessons and practice.

PhET Interactive Simulations is a product inspiration for accessible, inquiry-based simulations, not a source to copy. Create or license original simulations and content; do not reuse PhET branding, assets, source, or simulation content without an explicit compatible license and approval.

Recommended first-lab process:

1. Select one topic with a clear curriculum objective and a small set of observable learning outcomes.
2. Consult a subject teacher and identify the misconception or concept the simulation should help explore.
3. Prototype one interactive model with adjustable inputs, visible outputs, and a short guided activity.
4. Test usability, scientific correctness, accessibility, and performance on common phones and browsers.
5. Connect the lab to related Learnpedia lessons and optional practice questions.

Virtual Labs are learning tools, not necessarily precise scientific instruments. State model assumptions and limitations. Decide later whether labs are built in-house, commissioned, or licensed; whether they are web-only or offline-capable; and which curriculum or subjects to prioritize.

## Safety, privacy, accessibility, and policy requirements

The product may involve minors, public events, paid reservations, AI-generated content, and user-generated shoutouts. Safeguards are a launch requirement, not a follow-up.

- Apply age-appropriate privacy defaults and collect only data needed for learning, eligibility, operations, or payment.
- Define parental/guardian consent and visibility requirements for minors before enabling public profiles, paid attendance, public team rosters, or media features.
- Keep school performance reports consent-based and separate from public competition records.
- Never display sensitive student information in Arena views, public standings, shoutouts, or sponsor reports.
- Provide report, moderation, escalation, appeal, and audit workflows for teams, events, reactions, shoutouts, and AI output.
- Define who can host, moderate, cancel, and review an event; provide incident handling for live events.
- Use clear terms for paid seat pricing, event cancellation, refunds, and service interruption.
- Ensure accessible text, keyboard and touch interactions, captions or text alternatives where relevant, reduced motion, and a low-bandwidth fallback.
- Document retention and deletion for recordings, event chat/reactions, AI prompts, eligibility evidence, and payment data. Do not record camera/microphone by default.
- Review legal, child-safety, privacy, payment, consumer-protection, and content licensing obligations for target regions before launch.

## Recommended delivery plan

This sequence is a recommendation for discovery and implementation, not approval to build every feature at once.

### Stage 0 — Discovery and foundations

- Interview students at different class levels, teachers, school leaders, parents, individual learners, and prospective sponsors.
- Confirm target age range, divisions, class-level evidence, team sizes, event hosting, and school representation.
- Define rules for friendlies, round robin, and group-stage/knockout events.
- Set audience policy, seat capacity, price model, booking/refund rules, and shoutout moderation.
- Threat-model cheating, impersonation, harassment, payment abuse, privacy exposure, and live-event disruption.
- Prototype Arena screens in 2D first, then test the 3D treatment against accessibility and device constraints.
- Audit existing auth, roles, school/class membership, courses, CBT questions, events, notifications, payments, and reporting before choosing integration points.

### Stage 1 — Friendly live quiz pilot

Recommended initial scope:

- One age/level division and a small set of reviewed subjects.
- Teams and an event lobby with roster/readiness checks.
- A host-controlled, server-authoritative live quiz with synchronized questions, answer deadlines, scoring, reconnect handling, and results.
- Spectator-only view with the 3D Arena as a progressive visual layer and a usable 2D fallback.
- No spectator camera/microphone and no direct spectator-to-player communication.
- Emojis and shoutouts only when rate limiting, moderation, reporting, and event controls are ready.
- Pilot with invited participants before enabling public discovery or paid audience seats.

### Stage 2 — Team practice and school participation

- Let individual learners create teams and meet the division's level eligibility.
- Add teacher/school team creation and coaching without conflating school membership with paid school subscription.
- Integrate appropriate existing question banks only after confirming provenance, quality, permissions, and competition suitability.
- Offer practice and post-event topic review without exposing another learner's private progress.
- Pilot school identity and roster verification with a small number of partner schools.

### Stage 3 — Official tournaments

- Add official round robin and separate group-stage/knockout formats.
- Publish rules, standings, tie-breakers, schedules, result correction, appeals, and no-show procedures.
- Introduce reviewable eligibility evidence and audit trails.
- Add operational dashboards, moderation tooling, incident runbooks, and load tests.
- Keep prize-bearing competition disabled until integrity and dispute processes are proven.

### Stage 4 — Paid spectator seats

- Add event seat inventory, reservation lifecycle, payment, expiry, refunds/cancellations, waitlist, and support operations.
- Protect against overselling through transactional seat holds and idempotent payment handling.
- Clearly distinguish a confirmed paid seat from an uncompleted reservation.
- Pilot selected events with transparent audience policies and age-appropriate purchase guidance.

### Parallel track — AI Explainer and one Virtual Lab

- Pilot AI Explainer with a narrow subject/content set, grounding, feedback, and safety evaluation.
- Separately choose and build one Virtual Lab with subject-teacher validation and mobile testing.
- Define Gems policy and test transparent, rules-based awards before applying AI personalization.

## Technical planning outline

Verify the repository and production stack before implementation. The current app uses a React client, Express server APIs, and Supabase-backed data in several domains; this is context, not a mandate to keep every new capability in one service.

Potential bounded modules to design:

- **Competition catalog:** divisions, event types, published rules, schedules, visibility, and status.
- **Teams and rosters:** creator/coach roles, invitations, membership, division eligibility, school affiliation where relevant, and verification state.
- **Live sessions:** lobby, participants, spectators, readiness, current round/question, deadlines, reconnect state, and final results.
- **Question sets:** reviewed questions, answer keys, versioning, subject/topic tags, source/provenance, and event-specific snapshots.
- **Tournament operations:** fixtures, standings, tie-breakers, bracket advancement, disputes, and result audit history.
- **Audience and ticketing:** seat inventory, reservations/holds, payments, refunds, waitlist, and access credentials.
- **Moderation:** event roles, reports, filters, shoutouts, sanctions, and audit records.
- **Learning rewards:** rules-based Gem ledger, award reason, caps, reversals, and progress display.
- **AI and labs:** isolated provider/content integrations, feature configuration, consent/retention, evaluation, and feedback.

Use server-enforced authorization and transactional writes for eligibility, roster changes, seat holds, payment callbacks, answer deadlines, scoring, and tournament progression. Keep service secrets server-side. Use migrations with rollback/compatibility planning and focused tests for state transitions, authorization, duplicate requests, and time boundaries.

Do not pre-emptively create a separate microservice for each module. Choose persistence, real-time transport, hosting, and payment integrations after a small load model and architecture review.

## Initial acceptance criteria for the Arena pilot

The first friendly pilot is ready for invited-user testing when:

- An event clearly declares its division, schedule, rules, team limits, and participant/spectator roles.
- A user can create a team, but only an eligible roster can enter the selected division.
- A host can start and advance a session without relying on client-side score or timing claims.
- Players receive the same question and authoritative deadline; a late or duplicate answer cannot alter a locked result.
- Disconnect and reconnect behavior is documented and tested.
- Spectators can watch without access to player controls or private student records.
- Any enabled reactions/shoutouts are rate-limited, reportable, and subject to event moderation.
- The Arena remains usable on a supported mobile device without 3D rendering and respects reduced-motion preference.
- Event outcomes, eligibility changes, and host interventions can be audited.
- Staff have a tested incident, cancellation, and support procedure.

Paid spectator booking and prize-bearing official tournaments are explicitly outside this pilot until their policies and operational checks are approved.

## Product decisions to resolve before broad implementation

1. Which divisions and age ranges launch first, and what precisely qualifies a learner as having been in a class at that level?
2. What team sizes, substitutes, coach permissions, and roster-change deadlines apply?
3. How does an individual-created team prove level eligibility without requiring school partnership?
4. What evidence verifies a school-representing team, and who reviews it?
5. Are friendly events discoverable publicly, invite-only, or both?
6. Which question sources are permitted for practice and official competitions, and who reviews them?
7. What are the exact round-robin standings/tie-breaker rules and Champions League-style stages?
8. Who hosts and moderates events, and what happens if a host disconnects or violates policy?
9. Are shoutouts visible immediately, filtered, or pre-moderated? What report and sanction paths exist?
10. What audience limit, price, booking window, refund policy, and waitlist apply to paid seats?
11. What age/guardian controls apply to spectators and paid reservations?
12. Is audience camera/microphone out of scope long term, or a future opt-in role? What consent and moderation requirements would apply?
13. What are the exact Gem awards, caps, expiry, and future uses, if any?
14. Which AI Explainer subject/content set can be safely grounded and evaluated first?
15. Which Virtual Lab topic has the clearest learning objective and a feasible original simulation?
16. What usage, learning, safety, reliability, and unit-economics metrics determine whether to expand?

## Measures of success

Choose baselines, owners, and reporting periods before each pilot. Candidate measures:

- Eligible team sign-up and roster completion rates.
- Player join success, disconnect/reconnect recovery, answer latency, and event completion.
- Friendly repeat participation and team practice activity.
- Spectator attendance, reservation completion, refunds, and waitlist conversion after paid seats launch.
- Learning review or related practice after an event, not just live attendance.
- AI explanation helpfulness, factuality, source coverage, and harmful/unsupported response rate.
- Virtual Lab task completion and learner understanding checks.
- Gem award distribution, repeat activity, and abuse indicators.
- Moderation reports, response times, eligibility disputes, payment disputes, and incidents per event.
- Performance and completion rates across device classes, connectivity conditions, and accessibility modes.

Do not optimize for time spent, reactions, or paid attendance alone if it harms learning, safety, accessibility, or fairness.

## Out of scope for the first Arena pilot

- Public prize-bearing championships without verified eligibility, question integrity, dispute handling, and audit controls.
- Direct spectator-to-player chat or audience control of quiz outcomes.
- Always-on camera/microphone or event recording.
- AI-determined official scores, eligibility, winner selection, or sanctions.
- Transferable/monetary Gems or pay-to-win benefits.
- A broad catalog of Virtual Labs before one simulation is validated.
- A standalone Arena app or premature service split.
- Claims of improved grades or learning outcomes without evidence.

## Status and handoff

- **Agreed direction:** Anyone can create a team; competition entry depends on level eligibility. Teachers and schools may create teams. Parents and the public can watch. Spectator seats are paid reservations. Spectators cannot interact directly with players but may use emojis and shoutouts.
- **Agreed format distinction:** Friendly practice, official round robin, and a separate Champions League-style group stage followed by knockouts.
- **Proposed design guidance:** 3D is the Arena's visual identity; critical quiz controls remain accessible 2D UI. Start without audience camera/microphone.
- **Proposed companion features:** AI Explainer, AI-assisted personalization, study-completion Gems, and curriculum-aligned Virtual Labs.
- **Not implemented by this document:** All Arena/tournament features, paid spectator booking, Gems, AI Explainer, AI-powered gamification, and Virtual Labs.
- **Next actionable step:** Run Stage 0 discovery and produce a narrow friendly-quiz pilot specification with eligibility, event state transitions, moderation, and mobile 3D/2D prototype acceptance criteria.
