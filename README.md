# AutoHire Framework (Archived Prototype)

> **Status: Archived Reference Showcase** — Preserved cleanly as a full-stack TypeScript + React + Firebase + Gemini AI engineering prototype. Never exposes live credentials or user data.

Full-stack career workflow and resume-tailoring web application built with **React 19**, **TypeScript**, **Vite 6**, **Tailwind CSS**, **Firebase Auth / Cloud Firestore** (with schema-validated [`firestore.rules`](firestore.rules)), and **Google Gemini structured JSON outputs**.

## Key Engineering Highlights

- **Strict Firestore Security Rules ([`firestore.rules`](firestore.rules)):** Default-deny global fallback (`allow read, write: if false`), per-user UID ownership checks, field allow-listing, string length caps, and enum validation (`["Saved", "Applied", "Interviewing", "Offer", "Rejected"]`).
- **Structured AI Workflows (`src/components/`):** Schema-bound Gemini responses for role relevancy scoring, resume tailoring, and cover letter drafting.
- **Modular UI (`components/ui/`, `src/`):** Reusable accessible dialog, table, badge, tabs, and dashboard components.

## Local Setup

```bash
git clone https://github.com/manatoshtech09-collab/autohire-framework.git
cd autohire-framework
npm install

# 1. Configure Gemini key locally (never commit .env*)
cp .env.example .env

# 2. Replace placeholder values in firebase-applet-config.json with your own Firebase Web App config
npm run lint   # TypeScript typecheck (tsc --noEmit)
npm run build  # Production bundle -> dist/
npm run dev    # Start local dev server on port 3000
```

## Author

**Manatosh Maiti** — Trust & Safety & Platform Integrity Leader ([Portfolio](https://manatoshtech09-collab.github.io/) · [LinkedIn](https://linkedin.com/in/manatoshmaiti))
