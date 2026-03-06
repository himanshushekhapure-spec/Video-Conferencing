# Testing video calls through Cloudflare Tunnel

## Simple setup (no proxy)

### 1. Start backend and frontend (two terminals)

**Terminal 1 – Backend**
```bash
cd backend
npm run dev
```
(Listens on port 5000.)

**Terminal 2 – Frontend**
```bash
cd frontend
npm run dev
```
(Listens on port 3000.)

### 2. Start the tunnel (third terminal)

```powershell
.\start-cf-tunnels.ps1
```

The script tunnels to **port 3000** (frontend). It will print a URL like:
`https://xxxxx.trycloudflare.com`

### 3. Share that URL

**Both you and the other person open this same URL.** The site loads from the frontend; Next.js rewrites `/api` and `/socket.io` to the backend automatically.

### 4. Join a meeting

Host creates/joins from the dashboard, guest uses the same link.

---

## If the site can’t be reached

- Ensure **backend** (5000) and **frontend** (3000) are running before you run the tunnel script.
- The tunnel points to **localhost:3000** – if the frontend isn’t running, the tunnel URL will show “site can’t be reached”.

---

## Optional: proxy (if video still doesn’t connect)

If the site loads but video/signaling still fail, you can use the proxy:

1. Run **backend** (5000), **frontend** (3000), and **proxy**: `node proxy.js` (port 3080).
2. Start the tunnel manually: `cloudflared tunnel --url http://localhost:3080`
3. Share that tunnel URL. All traffic then goes through the proxy.

---

## Connection status on the meeting page

- **Socket: connected** – Signaling is OK. If it stays “connecting…”, the backend may be down or CORS blocking.
- **ICE: checking** then **connected** – WebRTC is OK. If it goes “failed”, the network may be blocking TURN.

Restart backend after changing server/CORS code; restart frontend after changing Next.js config.
