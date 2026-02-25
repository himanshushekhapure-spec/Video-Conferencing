# User-scoped meeting schema

Every meeting is owned by a user. Use the same `userId` (session) for creating and fetching.

## Tables

### `users`
- `id` (UUID) – primary key, used as `userId` in session/JWT.

### `meetings`
- `id` (UUID) – primary key.
- **`host_id` (UUID) – foreign key → users(id). This is the owning user (userId).**
- `meeting_code` (VARCHAR) – unique meeting code.
- `title` (VARCHAR), `created_at` (TIMESTAMPTZ).

**Creating:** set `host_id = session.user.id` (from JWT).  
**Fetching:** `WHERE host_id = $1` with `req.user.userId`.

### `scheduled_meetings`
- `id` (UUID) – primary key.
- **`created_by` (UUID) – foreign key → users(id). This is the owning user (userId).**
- `name`, `code`, `scheduled_at`, `created_at`.

**Creating:** set `created_by = session.user.id`.  
**Fetching:** filter by `created_by = $1` when listing a user’s scheduled meetings.
