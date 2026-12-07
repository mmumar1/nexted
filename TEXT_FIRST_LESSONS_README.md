# Text-First Lessons, Offline Downloads, and AI Explainer

This document describes Learnpedia's lesson experience built around readable lesson content, optional inline video, offline study, and an optional AI Explainer. Stage 1 is complete apart from cross-device print QA. Stage 2 offline downloads are implemented and pending verification; the AI Explainer is not yet available.

## Product direction

Keep Learnpedia's course, module, and lesson hierarchy. A student opens a lesson and can move through its learning material without needing a video. The lesson experience is organized into these views:

- **Lesson:** the saved lesson explanation, learning objectives, diagrams, takeaways, sources, flashcards, optional inline videos, and quiz where available.
- **AI Explainer:** an optional, online assistant for asking about the current lesson and requesting simpler explanations, examples, or guided follow-up.

The Lesson view is the default. Teachers can insert supported YouTube videos at the cursor within the lesson explanation; existing video links that appear after the explanation remain supported. A lesson remains readable without video. Keep module navigation, completion, enrollment, and subscription checks consistent with the existing course experience.

The goal is to make the explanation the primary learning material, reduce dependence on video, support students with limited data, and give teachers a repeatable lesson format. Do not require teachers to create or locate a video for every lesson.

## Current implementation context

- Lesson prose is currently stored as Markdown in `modules.content` and rendered in the course module view.
- Lesson content blocks support learning objectives, key takeaways, sources, reveals, and flashcards through `shared/lesson-content.ts`.
- Student lessons include browser-generated narration controls for the explanation and its objective, takeaways, and sources. This does not create a downloadable audio file; voice availability depends on the device and browser.
- The public lesson view includes its quiz inline when one is configured. School lessons retain their existing course and quiz access behavior.
- Markdown images and a separate module image are included in the print sheet. Image alt text is used for accessible descriptions and PDF captions; the print action waits for images and reports failures.
- Public and School Pro lesson editors can insert supported YouTube videos at a selected position in Markdown text. Existing separately stored video URLs still render after the lesson for backwards compatibility.
- Inline video embeds are online-only. Saved lessons show a clear notice that video playback is not included in the offline bundle; print output includes a usable video link at the video's position.
- Students can open the browser/device print flow to print or save the lesson as a PDF. The exact save/share option depends on the browser and device.
- Course and module access is authorization-sensitive. Offline copies and AI requests must not bypass existing access checks.
- Capacitor is not yet configured. A mobile wrapper alone would not provide offline support.
- Offline lesson bundles use a service-worker app shell, IndexedDB lesson data, and Cache API images; this does not create a server-side bundle or store authentication tokens in bundle data.

## Lesson experience

### Lesson view

Use the existing saved lesson content as the source of truth. Improve its structure incrementally rather than creating a parallel lesson system. A lesson may include:

- A concise learning objective and estimated study time.
- A well-structured explanation with meaningful headings and readable paragraphs.
- Accessible diagrams, examples, and other visual learning aids.
- Key takeaways, sources, and optional practice material.
- Render reveals and flashcards as portrait cards that flip to their explanation or answer. Keep the responsive grid filled without reserving an empty card slot; two cards share the row on wider screens and stack on narrow screens.
- Keep cards free of internal scrollbars. Limit reveal prompts and flashcard fronts to 120 characters, and explanations and answers to 400 characters so the full card text remains visible.
- Use no auto-added emojis or decorative icons on flashcards. A lightbulb may identify a reveal; keep the visible interaction cue to “Tap to open” while retaining keyboard accessibility.
- The existing quiz flow where configured, with active assessment answers protected from AI disclosure.
- Optional audio or translated text when an approved output is available.

Keep the full explanation available as text even when audio is offered. Provide clear loading, empty, unavailable, and error states for optional content.

### Navigation and accessibility

- Use semantic headings and landmarks, descriptive link and button names, and a logical reading order.
- Make lesson navigation and view switching fully keyboard-operable with visible focus. Use an accessible tab pattern only if the views behave as tabs; otherwise use ordinary navigation links or buttons.
- Ensure screen readers announce the selected view and relevant loading or download status.
- Support text resizing, reflow on narrow screens, sufficient contrast, and reduced motion.
- Give informative images useful alternative text; mark decorative images as decorative. Provide a text equivalent for diagrams when their meaning is not conveyed by surrounding text.
- Make reveal and flash cards usable without relying on color, hover, or a drag gesture; respect reduced-motion preferences and avoid internal scrolling.
- Provide accessible audio controls and a transcript when generated audio is available. Do not autoplay audio.
- Target WCAG 2.2 AA during design and testing; do not describe the product as conformant until it has been evaluated.

## Offline download flow

Offer a clear **Download lesson** action and, if useful, a **Download module** action. Let learners choose optional items such as translated text or audio so they can manage data and device storage. Show the selected bundle's estimated size before download and its downloaded/available status afterward. Do not promise a fixed few-megabyte maximum until representative content and media have been measured.

Also offer **Save lesson as PDF** so a student can save the lesson explanation on their device. The current action uses the browser/device print flow; the learner chooses print or a PDF destination where supported. Include the lesson title, useful source links, objective, takeaways, interactive lesson blocks, every Markdown image, and any separate module image. Wait for images to load and clearly report failures. The export is a convenient saved copy, not a replacement for the responsive lesson page or the offline lesson bundle; preserve the structured, reflowable lesson for accessibility and interactive flashcards.

A downloadable lesson bundle may contain:

- The lesson text and its structured content blocks.
- Required small images or diagrams with their text alternatives.
- Flashcards and eligible non-sensitive practice material.
- Optional translated text or compressed audio files, only when available and selected.
- A manifest with lesson/module identifiers, content version, asset sizes, and download time.

The PDF export is separate from an offline lesson bundle unless the learner explicitly chooses to include it. The current browser/device print flow does not persist PDF bytes in the backend; a future direct-download implementation must deliver the file to the device without storing permanent PDF bytes in database rows. If generation happens on the server, stream the result or use temporary storage with a defined cleanup policy.

### Storage boundaries

- Keep structured lesson data and download metadata in the existing database; do not store audio/video file bytes in database rows.
- Store larger downloadable assets in object storage. Use the existing private-storage and access-control patterns where course access requires them.
- Store a learner's offline bundle on the learner's device using an appropriate persistent web storage mechanism, such as IndexedDB and the Cache API. A future native wrapper may need platform-specific storage handling.
- The student's local copy consumes device storage. Server object storage and network delivery consume Learnpedia storage and bandwidth; these are separate costs.
- A downloaded PDF is stored on the student's device. Generating it on demand should not create a permanent backend copy; include any temporary file or delivery costs in the implementation design.
- Allow learners to remove a downloaded lesson or module and report its approximate local size. Handle unavailable, full, or cleared browser storage without losing server-side progress.
- Use versioned manifests and content hashes so updates can be identified and downloads can be resumed or safely replaced.

### Offline behavior and progress

- Clearly mark content as available offline and identify any unavailable online-only features.
- The downloaded lesson and selected assets must open without a network connection after a successful download.
- AI explanations require an internet connection in the initial scope. When offline, explain that the feature is unavailable and keep the downloaded lesson accessible.
- Define quiz support separately. Do not silently claim that a quiz is available offline unless its attempt, answer-validation, and synchronization behavior is implemented and tested.
- Define how progress is recorded offline. Queue only the minimum required progress events locally; synchronize them after reconnect with idempotent server writes and clear handling of duplicate or conflicting updates.
- Recheck entitlement and authorization when downloading and when synchronizing. Decide and communicate how long a downloaded copy remains usable if a learner's access changes; offline access cannot be revoked while the device is disconnected.
- Do not cache authentication secrets, private API credentials, or content the learner is not authorized to access.

## AI Explainer

The AI Explainer is an optional learning aid, not the authority for course content or an assessment answer key. Start with a narrow pilot and a provider-independent server interface. DeepSeek may be evaluated as one provider, but do not describe any provider or free quota as permanently free or guaranteed.

### Entitlements and pricing

- Include a defined, limited AI question allowance with eligible paid learner plans for public-course lessons. AI access does not expand the learner's underlying course entitlement.
- Account for school-course AI usage separately through a school-term allowance or an explicitly priced school add-on. Questions about school-owned lessons use the owning school's allowance, not a student's personal allowance.
- Do not promise unlimited AI usage or assume a provider's API will remain free. Enforce per-learner and per-school usage and spend caps; communicate when an allowance is exhausted and do not apply surprise overage charges.
- Measure token use and provider cost during the pilot before setting allowances or school pricing. Keep provider prices and limits configurable, and do not silently change existing learner or school plan prices to cover AI.

### Student experience

- Open the explainer in the current lesson context and let the student ask a question or request a simpler explanation, example, or guided hint.
- Ground responses in the current lesson content or an explicitly approved knowledge source. Include a reference to the relevant lesson section when possible.
- Clearly label generated responses as AI-generated. Encourage checking the lesson or asking a teacher when the answer is unsupported or uncertain.
- Provide a way to report a response and recover from rate limits, provider errors, and network failures.
- Do not send active quiz questions, expected answers, private student records, or unrelated personal data to the model. Define what context is shared before launch.
- State when the feature needs a connection. Do not imply it is included in an offline download.

### Backend and privacy requirements

- Keep provider API keys and provider calls on the server. Never place a shared provider key in browser code, mobile app assets, or public configuration.
- Authenticate each request and verify course/module access before retrieving lesson context or sending a prompt to a provider.
- Add per-user and platform usage limits, request-size limits, timeouts, bounded retries, and operational monitoring before making the feature generally available.
- Minimize prompt data and retention. Review provider terms, privacy practices, regional availability, age suitability, and applicable consent requirements before sending learner content or questions.
- Avoid logging full student prompts or responses by default. Define any retention needed for abuse reporting or quality evaluation, and disclose it.
- Evaluate answer quality, lesson grounding, hallucination behavior, unsafe output handling, latency, and cost with representative lessons before expanding subjects or languages.
- Make provider/model and pricing configurable on the server. A free-tier limit changing must not break lessons or cause an unbounded bill.

## Delivery stages

### Stage 1: Text-first lesson foundation

- [x] Refine the existing module view into a readable lesson layout while retaining the current course/module data model and access rules.
- [x] Add optional learning objectives, takeaways, and sources to public and school lesson authoring and rendering; support these fields in Word imports.
- [x] Keep narration browser-generated and clearly distinct from downloadable audio; include structured metadata in narration.
- [x] Add an inline quiz to the public lesson view when one is configured.
- [x] Add a print/save action with print-only lesson content and wait for lesson images; report images that could not be loaded.
- [x] Support descriptive alt text for separate module images and use Markdown image alt text in print captions.
- [x] Verify Chromium print-media layout at desktop and mobile-sized viewports with a long lesson, available images, captions, and a failed-image case.
- [x] Confirm the browser/device print flow can save the lesson as a PDF (user verified).
- [x] Apply the module image-alt database migration before deploying.
- [ ] Verify long-PDF pagination and print/save menus across desktop Chrome and mobile Chrome/Safari on real devices.

### Stage 2: Offline lesson downloads

- [x] Target secure-context browsers with service worker, IndexedDB, and Cache API support; feature-detect these capabilities and report when storage is unavailable. Browser storage may still be evicted under device storage pressure.
- [x] Download one lesson at a time for public courses and assigned School Pro lessons. The server rechecks the learner's current course, subscription/prerequisite, school membership, and assignment access for each download or renewal.
- [x] Store lesson text, structured metadata, reveals, flashcards, and the lesson's rendered images on the device. Keep quizzes, AI, video playback, and progress synchronization online-only.
- [x] Record a content hash, bundle version, approximate stored size, and a seven-day offline access window. Renewal requires an online server access check; signing out clears locally saved bundles.
- [x] Add an offline lesson library, reader, status/expiry display, and local removal.
- [ ] Test authorized and denied downloads, airplane mode on supported mobile devices, interrupted/over-quota image downloads, browser storage eviction, expiration, renewal, and removal.
- Progress synchronization is not in this release; design an idempotent event model and conflict behavior before adding it.

### Stage 3: AI Explainer pilot

- Select a small, approved course/lesson set and define target learner age group, languages, and allowed use cases.
- Implement a server-side provider adapter, lesson grounding, access checks, privacy disclosures, rate limits, and error handling.
- Evaluate response quality and provider costs before expanding availability.
- Keep the lesson readable and usable when AI is unavailable or disabled.

### Optional video support

- Keep video optional and clearly subordinate to the core explanation. Avoid downloading video by default; make any future video download an explicit, size-visible choice.
- Review captions, transcripts, playback controls, data use, hosting cost, and access permissions before release.

## Initial acceptance criteria

- A student can follow course → module → lesson navigation and see a complete text-first lesson without opening a video or AI view.
- A teacher can insert an optional YouTube video between lesson text sections, and students can view it inline without disrupting the surrounding Markdown.
- Existing module content, flashcards, quiz entry points, progress indicators, and access rules continue to work.
- Lesson view switching and portrait reveal/flash cards work with keyboard, screen reader, and touch at mobile and desktop sizes; cards show all permitted text without internal scrollbars and two-card layouts do not reserve an unused column.
- A downloaded lesson opens with the device offline and reports its status and approximate size; removing it releases the local copy without deleting the server lesson.
- A student can use the browser/device print flow to save the lesson as a PDF; the export contains its title, readable content, and available lesson images, and reports images that failed to load.
- AI is clearly optional, labeled as generated, unavailable offline, access-checked on the server, and unable to expose provider credentials to the client.
- Online failures in audio, downloads, or AI do not hide or block the core lesson text.
- Tests cover authorization, download/version behavior, offline rendering, AI request limits and failures, and regression of existing lesson navigation.

## Open product decisions

- Confirm the supported browser/device matrix after testing current mobile Chrome and Safari; offline downloads require a secure context and service worker, IndexedDB, and Cache API support.
- Should future offline quizzes include answer validation and attempt synchronization, or remain online-only?
- Should future downloads support whole modules in addition to one lesson at a time?
- Which languages and audio formats are launch requirements, and who reviews translated content?
- Should the seven-day offline access window change after learner and school pilots?
- Which AI provider(s), model(s), course sources, age groups, and usage limits are approved for the pilot?
- What prompt/response retention, reporting workflow, and student/guardian disclosures are required?
- Which object storage/CDN arrangement and budget limits will serve generated audio and other downloadable assets?

## Related documentation

- [Multilingual Lesson Audio and Translation](./MULTILINGUAL_AUDIO_README.md)
- [Capacitor Mobile App Conversion Guide](./CAPACITOR_MOBILE_APP_README.md)
- [AI Explainer product direction](./LEARNPEDIA_ARENA_AI_LABS_PRODUCT_BRIEF.md)
