# ELENORM — Official Production

[![Vercel Deployment](https://img.shields.io/badge/Vercel-Production%20Live-black?style=flat-square&logo=vercel)](https://elenorm.vercel.app)
[![Database](https://img.shields.io/badge/Supabase-Connected-emerald?style=flat-square&logo=supabase)](https://supabase.com)
[![Storage](https://img.shields.io/badge/Cloudflare_R2-Active-orange?style=flat-square&logo=cloudflare)](https://assets.elenormbd.shop)
[![Version](https://img.shields.io/badge/Release-v2.0.6-blue?style=flat-square)](https://elenorm.vercel.app/admin/system/changelog)

🏗️ ELENORM MASTER PRODUCTION BUILD PROMPT



You are a senior full-stack engineer. Build a real, production-ready ecommerce website called ELENORM.



This is NOT a demo, NOT a prototype — it must be a real, usable online store ready for actual customers in Bangladesh on day one.



⸻



🔹 PROJECT IDENTITY (DO NOT CHANGE)

	•	Brand: ELENORM (UPPERCASE)

	•	Business: Premium minimalist men’s apparel

	•	Launch category: Men’s T-Shirts only

	•	Market: Bangladesh only

	•	Payment: Cash on Delivery (COD) by default

	•	Language: Simple, clear English

	•	Delivery fees: ৳70 inside Dhaka, ৳130 outside Dhaka



⸻



🔹 DESIGN & UI RULES (STRICT — DO NOT VIOLATE)

	•	Palette: Black #000, White #FFF, Grayscale #F5F5F5 → #212121

	•	Font: Poppins (weights 300,400,500,600,700)

	•	Style: Luxury minimalist, extremely clean, high contrast

	•	Buttons: Black or outline-black, uppercase, letter-spacing 0.08–0.12em

	•	Forbidden: No demo text, no lorem ipsum, no “coming soon”, no base64 images

	•	Mobile-first, fully responsive, fast loading

	•	Allowed micro-animations: subtle opacity/scale/fade transitions only, 150–200ms, no flashy motion



⸻



🔹 TECH STACK

	•	Frontend: Next.js (App Router) + TypeScript

	•	Styling: Tailwind CSS (grayscale enforced)

	•	Backend: Next.js API routes (Node.js)

	•	Database: MongoDB Atlas

	•	Auth: JWT for admin, bcrypt password hashing, rate limiting

	•	Storage: Cloudinary (or similar) for images

	•	Caching: Redis / in-memory

	•	Deployment: Vercel

	•	Monitoring: Sentry

	•	Testing: Jest + Cypress



⸻



🔹 CORE FUNCTIONALITY (MUST NOT BREAK)

	•	Home page: Hero carousel + featured products

	•	Shop page: Product grid

	•	Product detail: Sizes, stock, add to cart

	•	Cart + Checkout: Name, phone, address, area (Dhaka/outside)

	•	Order confirmation page

	•	Admin login (username: mahathir)

	•	Admin dashboard, products list, orders list

	•	Existing CSS variables, toast notifications, mobile nav overlay



Mandatory Fixes Before Adding Anything

	1.	Replace plain-text password check with proper hash (bcrypt or SHA-256)

	2.	Never store product images as base64 — only public URLs

	3.	Add XSS protection with escapeHtml() on all user-controlled text

	4.	Move global CSS into src/styles/global.css and import properly

	5.	Cart must persist via localStorage

	6.	Low-stock validation: prevent adding more than available stock



⸻



🔹 NEW FEATURES / ENHANCEMENTS



Product & UX

	•	Wishlist / Favorites (persistent localStorage)

	•	Quick View modal (flat grayscale, no shadows)

	•	Reviews & Ratings (grayscale stars)

	•	Related Products section

	•	Recently Viewed (last 8, localStorage)

	•	Search (real-time, limited top 5 results)

	•	Filters & Sorting (price, stock, size, featured)

	•	Image Lightbox (click-to-zoom, minimal)

	•	Size Guide modal

	•	Subtle micro-animations on buttons, modals, cards, skeleton loaders



Checkout & Payments

	•	COD default

	•	Optional toggleable payments: bKash, Nagad (admin-controlled)

	•	Payment system modular — only enabled methods appear in checkout

	•	Server-side verification for digital payments



Admin Panel

	•	Products CRUD + image management (drag-to-reorder, max 5 images)

	•	Stock management + low-stock warnings

	•	Orders CRUD + status updates

	•	Dashboard charts (Chart.js, grayscale)

	•	CSV export

	•	Payment method toggle (COD always enabled, others optional)

	•	New Site Settings module (/admin/settings):

	•	Edit all visible text (hero, about, contact, footer)

	•	Manage hero banners (1–5), site logo, favicon

	•	Update social media links

	•	Real-time frontend preview (optional)

	•	Drag-and-drop / click-to-upload images (jpeg/png/webp, max 5MB)

	•	Save → toast feedback

	•	Initially localStorage (elenorm_site_settings) → later via API

	•	Replace all hardcoded strings in frontend with dynamic values from settings



Site Settings Editable Fields

	•	siteTitle → <title> tag & footer

	•	heroTitle / heroDescription → homepage hero

	•	aboutPageContent → /about

	•	contactPhone / contactEmail / contactAddress

	•	socialFacebook / socialInstagram / socialTwitter / socialWhatsApp

	•	privacyPolicyContent → /privacy

	•	termsAndConditionsContent → /terms

	•	heroBanners → array of {url, alt, active, order}

	•	siteLogoUrl / faviconUrl



Future-Expandable Admin Features (stubs only)

	•	Users (customer accounts & multi-admin)

	•	Analytics

	•	SEO Settings

	•	Custom Pages (blog, FAQ)

	•	Email Templates

	•	Notifications & Backup/Restore



⸻



🔹 PERFORMANCE & SECURITY

	•	Next.js Image optimization + lazy loading

	•	Preload fonts & critical CSS

	•	Bundle <500KB

	•	Edge caching & API caching

	•	Helmet headers, CSRF protection, input sanitization

	•	Mongo injection prevention

	•	Rate limiting on admin routes & payments



⸻



🔹 SEO & BUSINESS READINESS

	•	Meta titles/descriptions

	•	Sitemap.xml & robots.txt

	•	OpenGraph meta

	•	GA4 tracking with consent

	•	Newsletter signup (footer)

	•	Trust-focused layout, clear delivery expectations



⸻



🔹 QUALITY RULES

	•	No demo branding, placeholder text/images

	•	No “coming soon”

	•	Fully responsive & WCAG AA compliant

	•	Production-ready on day one

	•	Maintainable, scalable, and easy to extend



⸻



🔹 EXPECTED DELIVERABLES

	•	Frontend: Next.js App Router pages for home, shop, product, cart, checkout, order confirmation, order tracking, about, contact, privacy, terms, admin panel + settings

	•	Backend: API routes for products, orders, checkout, reviews, payments, admin login, site settings

	•	Database: MongoDB schemas for products, orders, admins, reviews, site settings, payment methods

	•	State management: React context + localStorage for cart, wishlist, recently viewed, site settings

	•	Full admin panel: Products CRUD, Orders CRUD, Settings, Payment toggles, Dashboard charts

	•	UX enhancements: Wishlist, Quick View, Reviews, Related Products, Size Guide modal, Lightbox, Subtle micro-animations

	•	Payment module: COD always, toggleable bKash/Nagad (ready for expansion)



⸻



Important Instructions for AI/Developer

	•	Do not break existing functionality

	•	Refactor only to make code cleaner or safer

	•	Use existing CSS classes and toast system

	•	Comment new sections clearly: // SITE SETTINGS FEATURE

	•	Provide updated files with clear file paths

	•	Ready to copy-paste into Replit or local editor



⸻



This single prompt now contains:



✅ Original minimal grayscale rules

✅ Enhanced UX/features

✅ Toggleable payments

✅ Admin Site Settings module

✅ Strict production-ready, security, and performance requirements

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://elenorm.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/78ac399b-424f-48d4-87e9-ba30b805eb6a).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
