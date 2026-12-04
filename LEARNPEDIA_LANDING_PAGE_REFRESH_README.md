# Learnpedia Landing Page Refresh

**Status:** Landing-page refresh implemented. The school section now uses the supplied school UI screenshots. Product screenshot approval, testimonial permissions, and course catalog availability still need final verification before public launch.
**Reference:** [Haaja](https://www.haaja.app/), used as inspiration for clarity and proof, not as a visual or copy template.

## Goal

Make Learnpedia's value immediately understandable and credible. Learners should quickly see what they can learn and how the product helps; schools should see how Learnpedia supports their teaching and what to do next. Organizations should have a clear partnership path without being presented as users of a product workspace that does not exist yet.

## What works in the reference

- A specific headline that states the product's value.
- A short explanation in plain language.
- A real product artifact in the hero (a receipt), rather than relying on a generic stock image.
- A familiar problem followed by concrete benefits.
- Product screenshots and a simple day-in-the-life story that show how the product is used.
- Pricing and FAQs that answer practical questions.

The useful pattern is **specific claim → visible proof → clear next step**. Learnpedia should adapt that pattern to learning, not copy Haaja's language, layout, or business imagery.

## Learnpedia direction

Pair an aspirational message with authentic product proof:

> **Learn Beyond Limits.**

The landing page uses this headline with Learnpedia's existing identity and leads with learners across secondary school, university, and professional study. The hero now shows a real lesson screen captured from the Learnpedia staging site. Schools have a separate section explaining their distinct learning space; organizations are presented only as potential partners.

## Target page flow and implementation status

1. **Hero:** implemented as one static learner value statement with account and learning-path calls to action, alongside an authentic Learnpedia lesson screenshot.
2. **Problem and benefit:** no standalone problem section was added; the copy stays focused on lessons and practice without claiming unverified learning outcomes.
3. **Learner product proof:** the hero uses a real lesson screen from the Learnpedia staging course preview. Confirm the capture is suitable for public use and contains no sensitive learner information before launch.
4. **Learning journey:** implemented as the sequence choose a course → work through a lesson → practise and review.
5. **School proof section:** the section pairs the school partnership message with real staff workflow screenshots for member invitations and private-course creation. The images are optimized WebP files scaled without materially changing their proportions.
6. **Organization partnership path:** offer organizations a clear way to discuss a partnership. Do not suggest that organization workspaces, billing, or dashboards are available.
7. **Learning paths and courses:** the secondary, university, and professional routes remain. Unverified hard-coded course examples were removed.
8. **Learner feedback:** the existing testimonials are now static cards; permission and attribution still need confirmation.
9. **Pricing:** existing learner subscription pricing is retained. No FAQ section was added.
10. **Final calls to action:** learner signup and separate school/organization partnership paths are present.

## School and organization proof direction

The landing page explains the school learning model beside two supplied screenshots of the actual school staff flow: invitations/student join codes and private-course creation. These are compact WebP images with their original proportions preserved. The screenshots should still be reviewed for visible OS overlays and approved for public use before launch.

- Make schools visible as a real product audience, not a footnote in learner copy. When an approved school account is available, show the workflow in context: a teacher/admin targets a private resource or course to a class, followed by the learner's school-specific learning view.
- Prefer real Learnpedia school UI captured with anonymized demo data. The strongest proof should show the actual class assignment or student course experience, not a generic classroom photo or a fabricated dashboard.
- Use a short caption to explain the value of the visible workflow, such as helping a school share its own learning materials with its own students. Keep this distinct from public Learnpedia courses and individual subscriptions.
- Give schools a dedicated CTA to explore school partnerships or contact Learnpedia. Link it to the existing school partnership path only after verifying the destination and current form flow.
- Organizations are currently a partnership-interest path only. A dedicated organization workspace, memberships, billing, or learner entitlements are not implemented. Use a partnership CTA rather than claiming those product capabilities.
- The School Pro progress/quiz migration must be applied and the flow verified before screenshots or copy present those features as live.

## Content and trust requirements

- Prefer real Learnpedia product screenshots or carefully labelled demo data over generic stock photos as product proof.
- Use real, anonymized school-course/class screenshots for the school proof section; do not imply unimplemented organization workspaces.
- Use only verified claims and currently available functionality. Do not promise learning gains or outcomes without evidence.
- Do not imply that school reporting, school posts, external exam imports, or Tier 3 private courses are available until implemented and validated.
- Keep school partnership messaging separate from learner subscription messaging; they are different products and audiences.
- Obtain permission for testimonial quotes, names, photos, and school identifiers; anonymize student data in screenshots.
- Keep the page fast, responsive, accessible, and clear on mobile. Preserve keyboard access, readable contrast, descriptive image text, and reduced-motion behavior.

## Implementation checklist

- [x] Implement the static learner hero, responsive learning paths, and authentic learner lesson screenshot.
- [x] Explain the distinct school learning model without presenting a fabricated school UI.
- [x] Replace the school proof text card with two supplied school workflow screenshots and remove the learning-path category badges.
- [x] Add school and organization partnership calls to the existing partnership form; its first step lets applicants choose the appropriate path.
- [x] Remove the testimonial carousel, unverified course cards, generic partner-category marquee, and remote stock photos.
- [ ] Confirm approval to use the learner and supplied school screenshots publicly; replace any visible OS overlay with a clean capture if needed.
- [ ] Confirm testimonial permissions, displayed feature/pricing details, and course availability before public launch.
- [ ] Run the project type-check/build and review desktop/mobile browser layouts and navigation.

## Scope boundaries

- Rebranding or changing Learnpedia's product positioning beyond clarifying the learner value.
- Copying Haaja's text, visual assets, or exact page design.
- Changing school partnership features, pricing, or application flows.
- Making unverified claims about learner outcomes or partner availability.
