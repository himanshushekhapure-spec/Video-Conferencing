# Backend — Cognify Meet API

Node.js + Express API. Uses PostgreSQL (raw SQL via `pg`), no ORM.

## Prerequisites

- Node.js 18+
- PostgreSQL (for full functionality)

## Setup

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Environment**
   - Copy `.env.example` to `.env` if you need a template.
   - `.env` is already present with defaults.
   - Set `DATABASE_URL` to your PostgreSQL connection string, e.g.:
     ```bash
     DATABASE_URL=postgresql://postgres:postgres@localhost:5432/cognify_meet
     ```
   - Create the database if it doesn’t exist:
     ```bash
     createdb cognify_meet
     ```
     Or in `psql`: `CREATE DATABASE cognify_meet;`

3. **Run**
   ```bash
   npm start
   ```
   Or with auto-restart on file changes:
   ```bash
   npm run dev
   ```

Server runs at **http://localhost:4000** (or the `PORT` in `.env`).

- **Health:** `GET http://localhost:4000/health` → `{ "status": "ok" }`

If `DATABASE_URL` is not set, the server still starts; the app will log that the database is disabled.
