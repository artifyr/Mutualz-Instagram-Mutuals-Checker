# MutualZ

A fully local, self-hosted Node.js & Express web app for finding follower and following overlaps between Instagram accounts—with live progress streaming and a modern dark UI. Everything runs locally on your machine with no external servers or data collection.

![MutualZ Preview](assets/preview.jpg)

## Features

- **Three Comparison Modes**
  - **Mutual Followers** — Find accounts that follow both target profiles.
  - **01's Following → Follows 02** — Find accounts that Profile 01 follows who also follow Profile 02.
  - **Mutual Following** — Find accounts that 2 or 3 target profiles all follow.
- **Public & Followed Private Accounts** — Works with public profiles and private profiles you follow using your session cookie.
- **Live Progress Streaming** — Real-time Server-Sent Events (SSE) show page-by-page fetch progress.
- **Verified & Private Badges** — Displays verified and private status directly on each result card.
- **In-Memory Caching** — Reuses previously fetched follower/following lists during the active server session.
- **Quick Filtering & Export** — Live search filter, one-click username copy, and direct profile links.

## Requirements

- [Node.js](https://nodejs.org/) v18+ (uses built-in `--watch` for hot reload)
- An Instagram `sessionid` cookie

## Quick Start

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment**
   Copy `.env.example` to `.env` and add your Instagram session ID:
   ```bash
   cp .env.example .env
   ```
   ```env
   PORT=3000
   INSTAGRAM_SESSION_ID=your_instagram_session_id_here
   ```
   > **How to get `INSTAGRAM_SESSION_ID`**: Log in to Instagram in your browser, open DevTools (`F12`) → **Application / Storage** → **Cookies** → `https://www.instagram.com`, and copy the `sessionid` value. Using a secondary account is recommended.

3. **Run the app**
   ```bash
   # Development (with hot reload)
   npm run dev

   # Production
   npm start
   ```
   Open [http://localhost:3000](http://localhost:3000) in your browser.

## Notes

- Accounts with a large follower or following count will take longer to scan due to rate-limit pacing (1.5s delay per 50-user page).
- Intended for personal/local use only. Respect Instagram's Terms of Service.
