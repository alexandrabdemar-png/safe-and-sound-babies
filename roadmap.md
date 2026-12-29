- [x] Recall tracking for logged foods (packaged question, brand, status badges)
- [x] Fix "Add food" button on First Foods
- [x] Add food search when adding a food
- [x] Investigate Apple subscription discovery; repair hidden lookup failures and add native build preflight (rejected archive unavailable)
- [x] Verify purchase fixes with automated tests and signed-in web pricing checks (physical StoreKit purchase remains below)
- [ ] Complete physical-iPhone sandbox recording and App Store resubmission (requires owner’s device and Apple account)
- [x] Add and verify twelve matching food illustrations in Products and Food Log without changing safety rules.

- [x] Receipt import for products/foods (Pro, with recall-accuracy warning)
- [x] Bound email authentication to 10 seconds and preserve webview sessions
- [ ] Enable immediate signup (blocked: current hosted auth settings cannot be read by available tools; owner must enable Auto-confirm email)
- [x] Fix stalled Track/Milestones and bounded page loading with retry
- [x] Share Recall Radar count/list and move home card first
- [x] Test every mobile tab, Add, sign-out, invalid login, stalled login, and Milestones retry
- [ ] Verify successful fresh email signup/login and physical iOS session persistence (requires auto-confirm setting and device)
- [x] Apple 3.1.1: iOS app must never reach Stripe checkout/billing portal
- [x] Import the approved baby-product UPC spreadsheet into the shared catalog, retaining leading zeros, provenance, and duplicate protection
- [x] Verify spreadsheet recall annotations against official notices and store confirmed notices with model/lot restrictions, separate from general safety advice
- [x] Check signed-in search autofill and deployed barcode lookups for imported gear, food, and a flagged product
- [x] Offer typed barcode lookup, product search, and photo identification from the product scanner; verify all three in the signed-in preview
- [x] Scanner checklist: flashlight, consistent leading-zero/UPC-E matching, 3 s/8 s lookup messages, not-found and connection screens, barcode recall banner (verified notices only), saved last-50 scans, screen-reader status and 44 px buttons; verified in the signed-in preview
- [ ] Check the flashlight button and camera on a physical iPhone (needs a new App Store build)
- [x] Restore missing feedback storage; verify a real Help & Support idea submission, private access policy, and 21 feedback tests; remove the test message
- [x] Add an idempotent owner-email fallback for feedback when support-inbox delivery fails; verify the saved row and owner send result
- [x] Connect recall alerts, replacement reminders, caregiver invites, system-check alerts and feedback copies to the peaceofminebaby.com email sender
- [ ] Confirm a real email arrives once peaceofminebaby.com finishes verifying (waiting on domain verification; until then feedback falls back to the owner notification)
- [ ] Ship a new App Store build so iPhones register for push notifications (owner: Mac build and App Store submission)
- [x] Expand the feature overview to three short pages on the first Home visit, with account-scoped dismissal and manual replay; test new/seen/error states, navigation, and phone layout (account flags simulated in browser checks)
- [x] Unify product and interface icons in medium-weight blue; add eight name-matched toy illustrations and verify desktop/phone views.
- [x] Replace the "Other" box illustration with a hand-drawn basket and add twelve more name-matched toy illustrations (racing car, building blocks, magnetic tiles, stacking cups, xylophone, puzzle, doll, train, drum, kite, boat, rocking horse).
- [x] Swap the "Other" illustration from the basket to a hand-drawn label tag, remove the unused basket asset, and verify the tag renders for Other products in the signed-in app.

- [x] Add six-month alert deferral, clear removal wording, and replacement date filtering; verify date rules, simulated saved actions on phone/desktop, and recall visibility.

- [x] Correct the Once Upon a Farm FDA links and show affected lot/batch/best-by details; verified phone/desktop alert cards and 92 regression tests, preserved identifying data during sync and inline saves.

- [x] App Store listing refreshed (description + iPhone/iPad screenshots in Files) and initial accessibility pass: labels, contrast and selected states; scanned 22 screens at normal and enlarged text.
- [ ] Confirm VoiceOver and the largest text size on a physical iPhone, then paste the new description and screenshots into App Store Connect (owner).

- [x] Fix FDA verification links, including previously saved API URLs; signed-in alert cards and readable FDA destination verified, 99 regression tests pass.
- [x] Follow-up accessibility: smaller italic photo reminder, uncapped iPhone text sizing, focus visibility, reduced motion, and 11 screens checked at normal, 200%, and 312% text; targeted 13 tests pass. Corrected Apple billing cancellation disclosure. Physical VoiceOver checks remain above.

- [x] Add and verify product-specific recall confirmation, history, restoration, and repeat-check protection; 100 tests pass and signed-in confirmation/restore checks pass.

- [x] Refine all 58 product, food and toy icons with an elevated light-blue set; verified desktop/phone product screens and 60 regression tests.

## Current test-log and product-update work
- [x] Keep a private admin log of all system and feature tests.
- [x] Run every automated test; repair failing test fixtures and check the feature screens.
- [x] Automate a daily search for newly launched baby and kids products (owner chose Daily).
- [ ] Add this month's verified product announcements and check they are searchable.
- [ ] Verify saving products, food, bottles and milestones in the running app.
- [ ] Check the automatic jobs and finish recording the results.
