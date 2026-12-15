# Relief360 — Contracts & Bid Opportunities

A fully interactive enterprise demo application for Relief Enterprise, Inc. — managing government contracts and bid opportunities from qualification through submission and contract lifecycle management.

## Quick Start

Open `index.html` in any modern browser. No build step required — the application runs entirely client-side with React, Tailwind CSS, and Babel loaded from CDNs.

For deployment, serve `index.html` from any static hosting provider (Netlify, Vercel, GitHub Pages, S3, etc.).

## Features

### Core Modules
- **Executive Overview** — Pipeline metrics with animated counters, donut chart, deadline calendar, upcoming dues, top opportunities table
- **Bid Opportunities** — Kanban pipeline board (Qualification → Submitted), working filters, card stage advancement, bid/no-bid scoring, opportunity detail drawer
- **Contracts** — Contract operations with status cards, tabbed views, full detail drawer with modifications/financials/obligations/documents/activity tabs
- **Reports** — Financial summaries, pipeline-by-stage bars, contracts by status and organization

### Contract Management
- **Approvals** — Pending approval queue with approve/reject actions
- **Modifications** — Aggregated view of all contract modifications across the portfolio
- **Modification Review** — Split-pane document review with accept/defer/reject per change, applied changes update contract records
- **Funding** — Funding status across all contracts with burn-rate indicators
- **Deliverables** — CDRL tracking with delivery status and recurrence
- **Renewals** — Contracts sorted by days until expiry with renewal actions

### Supporting Features
- **Tasks (My Work)** — Kanban board + list view, 15 seeded tasks, create/update/filter
- **Calendar** — Month grid with bid deadlines, contract end dates, task due dates
- **Documents** — Document repository with version history, type filtering, upload simulation
- **Relief Intelligence** — Contextual AI assistant with real-time data insights, suggested questions, and chat interface
- **Global Search** — Search across all opportunities and contracts
- **Organization Switcher** — Filter all data by org (Relief Enterprise, Inc. / Relief Texas / Zlynx Enterprise)
- **Toast Notifications** — Action feedback with spring animations

### Design
- Midnight navy header with glassmorphism modals
- Spring-physics animations throughout (cubic-bezier spring curves)
- 3D card hover effects, staggered entrance animations
- Mobile-responsive breakpoints at 1024px, 768px, 480px
- Respects `prefers-reduced-motion`

## Data Persistence

All data persists in `localStorage` — changes survive page reloads. Clear localStorage to reset to seed data.

## Organizations

- Relief Enterprise, Inc.
- Relief Texas
- Zlynx Enterprise

## Tech Stack

- React 18 (CDN)
- Tailwind CSS (CDN)
- Babel standalone (CDN)
- No build tools required

## Deployment

### Static Hosting
Simply serve `index.html`. Works with:
- GitHub Pages
- Netlify (drop the file)
- Vercel
- AWS S3 + CloudFront
- Any web server (nginx, Apache)

### Cloud Server
```bash
# Example with nginx
sudo cp index.html /var/www/html/index.html
sudo systemctl restart nginx
```

## License

Proprietary — Relief Enterprise, Inc.
