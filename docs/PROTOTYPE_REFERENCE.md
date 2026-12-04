# SMART-Website prototype: what it is and what to reuse

## Stack (observed)
Node + Express 5 serving static files from the project root; helmet (CSP disabled), cookie-parser, express-rate-limit, bcryptjs, jsonwebtoken, multer (uploads), nodemailer (optional SMTP), Cloudflare Turnstile on the career form. Storage is JSON files in /data (one file per collection) behind lib/db.js (read/write with a per-collection lock, temp-file-then-rename writes). Uploads go through lib/blobStorage.js: Vercel Blob when a token exists, otherwise local /public/img/<folder>. One server.js (~2,550 lines) holds all routes.

## Public site (vanilla HTML/CSS/JS in /public)
Pages: index, About, Services, offer, Career, Gallery, Notice, Timeshift, Contact, login. Header: logo, 9 nav links, a Log In button, hamburger button + mobile menu panel. Footer: brand block (logo, name, tagline, dynamic social icons), "Explore" links, "Visit Us" contact list (address, phones, email, hours), CTA banner, copyright, back-to-top button.
Home page sections in order:
1. Hero: headline with an accent-coloured phrase, subtext, primary CTA, and a decorative TERMINAL CARD (three window dots, titlebar label, a typed command line with blinking cursor, an output line, and an animated progress bar that fills to a target percentage).
2. About preview (founder message + "Our Story" blocks filled from the About data).
3. Services preview grid (6 cards) with a click-to-open modal (category, title, description, duration, "Enroll Now" button).
4. Offers & flyers board (3 latest).
5. Notices list (4 latest, dated).
6. Gallery grid (6) with a lightbox.
7. Testimonials grid.
8. Working hours block with a live OPEN/CLOSED pill, current time text, status heading/detail, link to the full schedule page.
Also: a site-wide POPUP overlay (optional image, tag, title, body, CTA button, dismiss button) driven by admin data; scroll-reveal animations (initScrollReveals).
Data binding pattern: elements carry data-contact="..." / data-about="..." attributes and script.js fills them from /api/public/settings and /api/public/about (functions applyContactSettings, applyAboutContent, applyFooterSocialLinks, detectPlatformIcon picks an icon from the URL). Every list is rendered by JS from /api/public/<collection> with an empty-state message and a data-limit attribute.
Public palette (css/style.css): navy #1e2a6e, deep navy #141d52, red accent #d92b3e (dark #b4202f), ink #1c1f2e, muted #6b7080, page bg #f4f5f9, panel #eceef5, white. Fonts are plain system stacks plus monospace for the terminal.

## Admin dashboard (/admin, vanilla HTML/CSS/JS, admin.css)
Layout: fixed sidebar 240px (with a badge counting new inquiries), top bar 64px (menu toggle on mobile, avatar that opens a logout popup), content area with page title and cards. Tokens on :root: primary #1E5FBF (+hover, soft), success #16A34A, warning #D97706, danger #DC2626 (each with a soft background), bg #F6F7F9, surface #FFFFFF, borders #E4E7EC / #D0D5DD, text #101828 / #667085 / #98A2B3, radii 6/10/14, two shadows, system font stack + mono.
Pages: dashboard (stat cards, "recent" lists with "View all" links, quick actions), inquiries (list, status, stats), services, offers, careers, applications (private CV download), gallery, notices (with show/hide toggle), testimonials, about (sections editor + per-section photo), popups (reorder, photo), settings (contact info, weekly business hours grid with closed toggles and next-holiday select, service categories, career divisions, footer content: tagline, copyright, note, social links list, footer CTA banner). CRUD pages share one pattern: table/list + modal form + photo upload + toast messages.
Rule (.agents/rules/admin-fetch.md): every mutating fetch checks res.ok before a success toast; GET results are guarded with Array.isArray.

## API convention
/api/public/<x> = public read. /api/<x> (GET, POST, PUT /:id, DELETE /:id) = admin only. Extras: /:id/photo (upload), /:id/toggle, /:id/reorder, /:id/status. Admin pages are protected by requireAuthPage and admin APIs by requireApiAuth.

## Auth
One admin from .env. bcrypt password check, JWT in an HttpOnly SameSite=Strict cookie, optional "remember me", rate limits on login/password-change, and a password-change cutoff (token claim iatMs compared to the stored change time, so changing the password invalidates older sessions). No customer accounts, no 2FA, no CSRF token.

## What NOT to carry over
JSON files as the database, a single hard-coded admin, school wording, SMART images/logos, the Career/Applications/Courses/Gallery/Timeshift features (see PROJECT_SPEC for their replacements), unused MongoDB mentions, and any real .env.
