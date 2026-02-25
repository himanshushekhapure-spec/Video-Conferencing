# Share your local site with ngrok

Use these steps to get a public link so others can open your app (frontend + API) from the internet.

## 1. Install ngrok

- **Option A:** Download from [ngrok.com](https://ngrok.com/download) and add it to your PATH.
- **Option B:** Install via npm:
  ```bash
  npm install -g ngrok
  ```

Sign up at [ngrok.com](https://ngrok.com) (free) and run `ngrok config add-authtoken YOUR_TOKEN` once.

---

## 2. Start your app locally

- **Terminal 1 – Backend:** `cd backend` then `npm run dev` (runs on port 5000).
- **Terminal 2 – Frontend:** `cd frontend` then `npm run dev` (runs on port 3000).

---

## 3. Expose backend and frontend with ngrok

- **Terminal 3 – Backend tunnel:**
  ```bash
  ngrok http 5000
  ```
  Copy the **HTTPS** URL (e.g. `https://a1b2c3d4.ngrok-free.app`). This is your **backend public URL**.

- **Terminal 4 – Frontend tunnel:**
  ```bash
  ngrok http 3000
  ```
  Copy the **HTTPS** URL. This is the link you will **share** with others.

---

## 4. Point frontend to the public backend URL

So that the shared frontend talks to your backend through ngrok:

1. In `frontend/.env.local`, set:
   ```env
   NEXT_PUBLIC_API_URL=https://YOUR-BACKEND-NGROK-URL
   ```
   Example: `NEXT_PUBLIC_API_URL=https://a1b2c3d4.ngrok-free.app`

2. Restart the frontend dev server (Terminal 2: stop with Ctrl+C, then `npm run dev` again).

3. Reload the **frontend** ngrok URL in your browser to confirm API (e.g. login, meetings) works.

---

## 5. Share the link

Send the **frontend** ngrok URL (from Terminal 4) to the other person. They open it in the browser; no VPN or your network access needed.

**Notes:**

- Keep all four terminals running while you share.
- Free ngrok URLs change each time you restart the tunnel; update `NEXT_PUBLIC_API_URL` if you restart the backend ngrok.
- When done sharing, set `NEXT_PUBLIC_API_URL=http://localhost:5000` again for local-only use.
