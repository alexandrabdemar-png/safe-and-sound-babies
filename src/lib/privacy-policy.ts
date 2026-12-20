import { SUPPORT_EMAIL } from "@/lib/constants";

export const PRIVACY_POLICY_UPDATED = "December 20, 2026";

export const PRIVACY_POLICY = `Peace of Mine — Privacy Policy
Last updated: ${PRIVACY_POLICY_UPDATED}

We built Peace of Mine for parents who want to keep their children safe. This policy explains exactly what information we collect, why we need it, and how it is protected.

Note: Peace of Mine is an informational organization tool only. It is not a medical device, it does not provide medical advice, and it is not a substitute for your pediatrician or other qualified professional. Recall monitoring is provided on a best-effort basis and does not guarantee that any product is safe or free from recalls; always verify safety-critical decisions with the product manufacturer, official recall sources, and your child's healthcare provider.

──────────────────────────────────────
1. WHAT INFORMATION WE COLLECT
──────────────────────────────────────

Waitlist (optional)
• If you join our launch waitlist, we store your email address, your first name and your baby's stage if you give them, which link you came from (for example, TikTok), and that you agreed to be emailed. We use this only to tell you when Peace of Mine launches and to send occasional launch updates. You can unsubscribe at any time, or email us to have your waitlist entry deleted.

About your child
• Name — used to personalize the app and label the moments and products you log.
• Milestones you log (e.g. rolling, sitting, crawling, first steps) — used to time safety reminders to the developmental stage your child has actually reached, not a stored birthdate. We do not collect or store your child's date of birth, height, or weight.
• Milestone notes — optional free-text notes you write about your child's development.
• Emergency and medical info (optional) — if you fill out the Emergency Info card, we store allergies, medications, blood type, and the name/phone number of your pediatrician and an emergency contact. This is stored only for your own quick reference (and on a shareable link you explicitly choose to create) — we do not use it for any other purpose.
• Food and allergen notes (optional) — if you use the Starting Solids tracker, we store which foods you've introduced, whether you've flagged one as an allergen, and any reaction notes you write.

About your baby products
• Product name, brand, category, and barcode — used to match your products against public recall databases (see Section 3) and to surface expiration / replacement alerts.
• Identification photos (optional, Pro) — if you use “Show us your product,” your photo is resized on your device and sent once through Lovable's AI Gateway to an OpenAI model to suggest a product name, brand and category. The photo is not attached to the product and is not saved in your Peace of Mine database or file storage. Only the product details you confirm and save are kept. The model endpoint is configured for zero data retention. Lovable may keep diagnostic request and response logs when AI app context logging is enabled; these logs are separate from your account data.
• Manufacturer expiration date and purchase date — used to send you timely safety reminders.

About your account
• Email address — used to identify your account and send safety alert notifications.
• Subscription status — used to determine which features you have access to.
• Push notification identifiers (optional) — if you enable notifications, we store a device token (iOS) or browser push subscription (web) so we can deliver safety alerts to that device. This is removed automatically if delivery ever fails permanently (for example, if you uninstall the app), or immediately when you delete your account. Turning off individual alert categories in the app's notification settings does not delete the stored token — it only stops that category of alert from being sent to it.
• Home safety profile (optional) — details like whether your home has stairs, pets, a pool, or a car, used only to tailor which safety suggestions we show you.
• Feedback and bug reports (optional) — if you use the in-app feedback form, your message, account email address, and app version are stored in our private feedback table and sent to the app owner as an email notification through Lovable. Unless you switch it off in the form, it also includes basic device details (device type and OS version, browser/user-agent string, screen size, language, time zone, and the app screen you were on) to help us fix problems. When support-inbox email delivery is configured, the same details and any screenshots you choose are emailed to our support inbox. Plain-text owner notifications do not include screenshots, and screenshots are never stored in our database. Feedback is not stored in your account record and is not removed by deleting your account (see Section 4).
• Caregiver invites (optional, Pro feature) — if you invite a co-parent, grandparent, or nanny to share access to a child's profile, we store the invitee's email address and send them an invite link. The link expires after 7 days if not accepted.

What we do NOT collect
• We do not collect your own home address or payment card details. Payment is processed entirely by Stripe (web) or Apple (Pro purchased from the iOS app); we never see or store your card number.
• We do not use advertising trackers. The visit analytics provided by Lovable are described in Section 3.

──────────────────────────────────────
2. WHY WE COLLECT IT (PURPOSES)
──────────────────────────────────────

Safety alerts — When a recall is published by any of the official sources listed in Section 3, we compare it against the products you have added. If there is a match, we send you an alert. This is the core reason the app exists.

Milestone-based guidance — We use the milestones you log (not a stored birthdate) to time babyproofing and gear-check reminders to the developmental stage your child has actually reached.

Replacement reminders — For products like car seats, we use the product's own added date and the manufacturer's stated replacement interval — not any information about your child — to remind you when it may be time to replace it.

Bottle feeding logs — If you use the bottle-tracking feature, we store the times and amounts you record so you can spot feeding patterns.

App improvements — Aggregate, non-identifiable statistics (total number of users, total products tracked, total recalls flagged) help us understand whether the app is working. No individual data is included in these statistics.

──────────────────────────────────────
3. WHO CAN SEE YOUR DATA
──────────────────────────────────────

You — Only you can read your child's profile, milestones, and product list. Every database query is enforced by Supabase Row-Level Security, which means our own server code cannot return your rows to a different user.

Caregivers you invite — If you use the Pro caregiver-sharing feature to invite a co-parent, grandparent, or nanny, that person can view and edit the profile, products, milestones, and alerts for the children you share with them, once they accept the emailed invite. You choose which children to share and can grant either edit or view-only access. Invite links expire after 7 days if unused.

Our team — Human team members (admins) can see only aggregate statistics: for example, "the app has 500 users and 1,200 products." Admins cannot query individual profiles, children's names, milestones, or product lists. This restriction is enforced at the database permission level, not just by policy.

Where recall data comes from — We read recall notices from public government sources: the U.S. Consumer Product Safety Commission (CPSC), the U.S. National Highway Traffic Safety Administration (NHTSA) and its recall dataset on data.transportation.gov, the USDA Food Safety and Inspection Service, Health Canada (recalls-rappels.canada.ca), and the EU Safety Gate (ec.europa.eu). We only read from these sources — nothing about you or your child is ever sent to them.

Face ID — If you turn on the Face ID lock in the iPhone app, your face or passcode is checked by Apple's iOS on your device. We never receive, store, or have access to your face data or passcode; the app only learns whether the check passed.

Where barcode lookups go — On iOS, scanning a barcode itself happens entirely on your device using Google ML Kit's on-device barcode scanner: the camera image is processed locally, the camera image and decoded barcode never leave your phone at that step, and nothing is sent to Google or Apple. Once a barcode is decoded (on iOS, or typed/scanned on the web), the barcode number alone (never your name, your child's data, or your account email) is sent to third-party product-identification services to find the product's name and brand: Barcode Lookup, UPCitemdb, Go-UPC, Open Food Facts, Open Beauty Facts, and Open Products Facts. If a lookup succeeds, the resulting product name/brand/barcode is cached in our shared product catalog so future scans of the same item are faster. That cache entry contains no information about you and is not tied to your account. We also pre-load that shared catalog with product records obtained from those same public and licensed sources (Open Food Facts, Open Beauty Facts and Open Products Facts data is used under the Open Database License; UPCitemdb, Go-UPC and Barcode Lookup under their own API terms). We do not scrape retailer or manufacturer websites, and no user data is involved in building that catalog.

Trusted processors — We share limited data with:
  • Resend (transactional email) — delivers caregiver invites, feedback emails, and safety-alert emails on our behalf; receives the recipient email address and message contents.
  • Supabase (database hosting, EU/US data centres) — stores your encrypted data.
  • Stripe (payment processing for purchases made on the web) — receives your email and payment details when you subscribe outside the iOS app; Stripe's privacy policy applies to that data.
  • Lovable (app hosting platform) — hosts the application servers, sends feedback notifications containing the message and details you include to the app owner, and its AI Gateway relays product-search text, product details, and the photos you explicitly choose for AI identification to an AI model (see below) on our behalf; does not have access to your database rows. When AI app context logging is enabled, Lovable may store request and response bodies for diagnostics; when it is disabled, only request summaries are kept. These diagnostic logs are not part of your Peace of Mine account or product records.
  • Lovable visitor analytics — Lovable collects this data for us. It uses no cookies, stores nothing on your device, does not keep IP addresses and does not identify you. We record clicks and other actions for every visitor, unless your browser sends a Global Privacy Control signal. We also count basic visit statistics for every visitor: pages visited, time on page, page speed and errors. This uses no cookies and does not identify you. The analytics records pages visited, where visitors came from, their country, browser, operating system and device type, how long they stay, how fast pages load, errors, and button and link clicks. Detailed data is kept for 90 days and daily summaries for one year. Lovable's privacy policy at https://lovable.dev/privacy explains how it handles this data.
  • Google — if you search for a product, your search text is sent through Lovable's AI Gateway to Google's Gemini model to help find matching products. If you choose "Sign in with Google," Google shares your account email/profile with us per Google's own privacy policy.
  • OpenAI — if you use Receipt import (Pro) and agree on that screen, the receipt photo you choose is sent through Lovable's AI Gateway to an OpenAI model to read the item names. Receipts can include your name, address or partial card number. If you use "Show us your product" (Pro), the product photo you choose is sent the same way to suggest a brand and product name. The model endpoint used for both features is configured for zero data retention. Peace of Mine does not save either identification photo to your account, database or file storage; only the items and product details you choose to save are kept. Lovable's separate diagnostic logging is described above. For Pro subscribers, a product's name and category (never your child's data) are also sent to an OpenAI model to look up safety and replacement guidelines.
  • Apple — if you choose "Sign in with Apple," or if you use the app on iOS with notifications enabled, Apple shares your account email (Sign in with Apple) or delivers push notifications (Apple Push Notification service) on our behalf. If you subscribe to Pro from the iOS app, Apple also processes that payment as the merchant of record: Apple, not us, collects your payment details, and Apple's own privacy policy applies to that transaction. We receive only your subscription status and an Apple-assigned transaction identifier — never your card details.
  • Your browser's push service (e.g. Google, Mozilla, or Microsoft, depending on your browser) — if you enable notifications on the web, delivers the notification on our behalf; it only ever sees an encrypted payload, not its contents.

We do not sell, rent, or share your personal data with advertisers, data brokers, or any other third parties.

──────────────────────────────────────
4. HOW LONG WE KEEP YOUR DATA
──────────────────────────────────────

Your data is kept for as long as your account is active. If you delete your account (see Section 5), your account, all of your children's profiles, milestones, products, medical/emergency info, food and bottle logs, caregiver grants and invites, subscription record, and notification tokens are permanently deleted immediately. Identification photos are not saved in your account, database or file storage; any diagnostic logs retained by Lovable follow the logging setting and retention rules described in Section 3.

Database backups and server logs are retained by our hosting provider according to the retention settings of the current hosting plan. Those settings may not include a fixed 7-day window (for example, automated backups may be shorter or not available on some plans). If deleted data still exists in a backup or log at the time of deletion, it is kept only until that backup or log expires as part of the provider's normal cycle and is used only for disaster recovery. If you need the exact retention window for your account, email ${SUPPORT_EMAIL} and we will confirm the current plan settings.

What is NOT removed by deleting your account:
• Feedback and bug reports you sent us — the message and device details are stored in our feedback table and sent to the app owner as an email notification; when support-inbox delivery is configured, they are also emailed to our support inbox. Deleting your account unlinks the feedback from you (your user ID is removed), but the message text remains. Email ${SUPPORT_EMAIL} and we will delete the message itself on request.
• Shared product-catalog entries created by a barcode scan — these hold only a product's name, brand, barcode, and category, contain nothing about you or your child, and are not linked to your account.
• Anonymised aggregate statistics (counts only, no personal data), which may be retained indefinitely.

──────────────────────────────────────
5. HOW TO DELETE YOUR DATA
──────────────────────────────────────

You have full control over your data:

• Delete a child — Go to Profile → tap the trash icon next to the child's name. This permanently deletes that child's profile, all milestones, and associated product alerts.

• Delete your account and all data — Go to Profile → Delete my account. No email is required. Account deletion does not cancel a subscription billed by Apple: cancel it separately in your App Store subscriptions to stop future charges. We attempt to cancel subscriptions billed through the website when you delete your account and warn you if that fails. Identification photos are not saved in your account, database or file storage. See Section 4 for retained data and the limits of deletion. If you'd rather request deletion by email instead, you can also write to ${SUPPORT_EMAIL} with the subject line "Delete my account".

• Export your data — Pro subscribers can download a complete JSON export of all their data at any time from the Profile page. Use this before requesting deletion if you want a copy.

──────────────────────────────────────
6. SECURITY
──────────────────────────────────────

• All data is transmitted over HTTPS. No unencrypted connections are used.
• Your database rows are protected by Row-Level Security; only your authenticated session can access them.
• Service keys that bypass RLS are used only for trusted system operations (recall syncing, alert generation, and Stripe webhook processing) and are never exposed to client code or human operators.
• Identification photos are transmitted over HTTPS for the requested identification and are not written to your Peace of Mine database or file storage. Only the product details you confirm are saved.
• Our hosting provider sets one strictly necessary cookie. It makes sure every page you load comes from the same version of the site. It holds no information about you and expires within 7 days.
• Error logs are sanitised before storage; email addresses, tokens, and other identifiers are stripped from log entries.

──────────────────────────────────────
7. CHILDREN'S PRIVACY
──────────────────────────────────────

Peace of Mine is an app for parents and caregivers to track their own children's data. The account holder must be 18 years of age or older. We do not knowingly collect personal information directly from children under 13.

──────────────────────────────────────
8. CHANGES TO THIS POLICY
──────────────────────────────────────

If we make a material change to this policy we will show a notice in the app at least 14 days before the change takes effect.

──────────────────────────────────────
9. CONTACT
──────────────────────────────────────

Questions about this policy or your data? We are happy to help.

  Email: ${SUPPORT_EMAIL}

We aim to respond within 48 hours.`;
