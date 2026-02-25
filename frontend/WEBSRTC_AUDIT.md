# WebRTC Architecture Audit & Root Cause

## Root cause: why guest video did not appear on host

The host’s **ontrack** event is what puts the guest’s stream onto the host’s remote video. For that to happen, all of the following must be true:

1. **Host has a single RTCPeerConnection** with tracks added **before** any offer.
2. **Host creates the offer only after the second user has joined** (so the offer is sent to the correct peer).
3. **Guest receives the offer**, sets it as remote description, creates an answer (with their tracks), and sends the answer **to the same room**.
4. **Host receives the answer** and sets it as remote description.
5. **ICE runs on both sides** and the connection reaches `connected` (or `completed`).
6. **Host’s remote &lt;video&gt; ref is set** when `ontrack` runs, and we assign `remoteVideoRef.current.srcObject = event.streams[0]`.

The failure was caused by a combination of:

- **Inconsistent or wrong signaling event names** (e.g. `user-connected` vs `user-joined` vs `ready`) so the host sometimes never created an offer, or created it at the wrong time.
- **Offer created before the second user joined**, or **offer/answer sent with wrong routing** (e.g. by socket id that changed or was not in the same room), so the guest never got the offer or the host never got the answer.
- **ICE candidates sent before remote description was set** on the other side, and not **buffered and drained** after `setRemoteDescription`, so the connection could stay in `checking` and never fire `ontrack`.
- **React effect re-running** (e.g. Strict Mode or dependency changes) causing a **second socket/PeerConnection** and cleanup of the first one; if the host’s first socket had already received `ready` and sent the offer, but then the effect cleaned up that socket, the **answer could be delivered to the disconnected socket**, so the (new) host PC never got the answer and never got the remote stream.
- **remoteVideoRef** not yet attached when `ontrack` fired (e.g. remote video rendered conditionally), so `remoteVideoRef.current` was `null` and the stream was never attached; without a **sync effect** that re-attaches when `hasRemoteStream` becomes true, the video stayed on “Waiting for others to join”.

So the “guest video not appearing” was not a single bug but **several conditions** that had to all be correct: deterministic room flow, one PC, tracks before offer, correct event names and roomId, ICE buffering/drain, and reliable assignment to `remoteVideoRef` (including a sync effect).

---

## Why the previous architecture failed

1. **Event naming and semantics**  
   Backend sometimes emitted `user-connected` with `userId`, and frontend expected `user-joined` or `ready`. When the names didn’t match or the payload differed, the host didn’t create an offer when the guest joined, or did it for the wrong peer.

2. **Peer-specific vs room-based signaling**  
   Using `to: userId` for offer/answer/ICE is fragile: socket ids can change on reconnect, and in React Strict Mode the host can get a new socket while the guest still sends the answer to the old one. **Room-based** signaling (`roomId` only, server does `socket.to(roomId).emit(...)`) ensures the other peer in the room gets the message regardless of which socket id the host has.

3. **Offer before second user joined**  
   If the host created an offer on “connect” or “join” instead of only when “room size &gt; 1”, the offer was sent when the guest wasn’t in the room yet, so the guest never received it and the host never got an answer → no remote stream.

4. **ICE race**  
   ICE candidates often arrive before `setRemoteDescription` has been called. If they weren’t buffered and then drained **after** setting the remote description (answer on host, offer on guest), `addIceCandidate` could fail or the connection could never complete, so `ontrack` never fired.

5. **Multiple PeerConnections or sockets**  
   Creating the PC inside “user-connected” / “offer” handlers or re-running the effect (e.g. `[meetingId, localStream]`) could create a second PC or socket. Cleanup of the first one could disconnect the socket that was supposed to receive the answer, so the host’s current PC never got the answer.

6. **remoteVideoRef not set when ontrack fired**  
   If the remote &lt;video&gt; was rendered only when `hasRemoteStream === true`, the ref was null when `ontrack` ran, so `remoteVideoRef.current.srcObject = ...` did nothing. A **sync effect** that attaches `remoteStreamRef.current` to `remoteVideoRef.current` when `hasRemoteStream` becomes true is required so the video appears even when the ref wasn’t set at the exact moment of `ontrack`.

7. **No guard against duplicate offer**  
   Without a guard (e.g. `offerCreatedRef` or `pc.localDescription`), “ready” or “user-joined” firing twice could trigger two offers and confuse SDP/ICE state.

---

## Current (correct) architecture

- **Backend**  
  - `join-room`: validate `roomId`, `socket.join(roomId)`. If `room.size > 1`, `socket.to(roomId).emit("ready")`.  
  - `offer` / `answer` / `ice-candidate`: validate `roomId`, then `socket.to(roomId).emit(...)` so the other peer in the room always receives.

- **Frontend**  
  - **One getUserMedia** (single effect, guarded so it doesn’t run twice).  
  - **One RTCPeerConnection** per participant (single `useRef`), created when we have `meetingId` and `localStreamRef.current`.  
  - **Tracks added once** right after creating the PC, **before** any `createOffer()`.  
  - **Offer only on “ready”**, with a guard so we only create one offer (`offerCreatedRef` / `pc.localDescription`).  
  - **Room-based signaling**: all emits use `roomId`; no `to: userId`.  
  - **ICE**: buffer candidates when `pc.remoteDescription === null`; drain after `setRemoteDescription` (after answer on host, after sending answer on guest).  
  - **ontrack**: set `remoteStreamRef.current`, `setHasRemoteStream(true)`, and assign to `remoteVideoRef.current` if non-null; **sync effect** re-attaches when `hasRemoteStream` is true so the remote video always shows.  
  - **Debug logs**: room joined, offer created/sent, answer created/sent, ICE sent/received/buffered/drained, ontrack, connectionState, iceConnectionState.

This gives a deterministic, room-based flow, a single PC, no offer before tracks or before the second user, and reliable remote video display so the guest video appears on the host.
