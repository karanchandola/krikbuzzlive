# Backend Architecture and API Guide

This guide explains how the current backend is structured and how its routes, simulator, persistence, AI services, and WebSocket feed work.

## 1. System overview

```text
HTTP clients ──> Express routes/controllers ──> MongoDB
                         │                       ├── users
                         │                       ├── matches and balls
                         │                       ├── predictions
                         │                       └── chat messages
                         │
                         ├── Redis: chat rate-limit counters
                         └── AI providers: Groq / Gemini

Demo simulator ──> MongoDB ──> simulator events ──> WebSocket hub
                                              └──> commentary worker ──> AI
```

The API is in `src/app.js`; `src/index.js` connects to MongoDB, starts the HTTP server and WebSocket hub, then starts Redis, the commentary worker, and the demo simulator. MongoDB database name is `krikbuzzlive`, appended by `src/db/index.js` to `MONGODB_URI`.

The simulator uses a built-in fictional match. It generates a delivery about every two seconds, stores the delivery and updated scoreboard, and emits events for live clients and background workers. This is a demo simulation, not a live external cricket data feed.

## 2. Configuration and startup

See the sample environment block in [README.md](./README.md#configuration). These settings are read by the backend:

| Variable | Required | Purpose |
| --- | --- | --- |
| `PORT` | No | HTTP port; defaults to `8000` |
| `MONGODB_URI` | Yes | MongoDB server URI; `/krikbuzzlive` is appended |
| `CORS_ORIGIN` | Recommended | Allowed browser origin; also checked for WebSocket upgrades |
| `ACCESS_TOKEN_SECRET` | Yes for auth | Signs access JWTs |
| `REFRESH_TOKEN_SECRET` | Yes for auth | Signs refresh JWTs |
| `ACCESS_TOKEN_EXPIRES_IN` | No | Access JWT lifetime; code default is `1d` |
| `REFRESH_TOKEN_EXPIRES_IN` | No | Refresh JWT lifetime; code default is `7d` |
| `REDIS_HOST` | Needed for chat | Redis host |
| `REDIS_PORT` | Needed for chat | Redis port |
| `REDIS_PASSWORD` | Depends on Redis | Redis password |
| `GROQ_API_KEY` | No | Groq provider credential |
| `GROQ_MODEL` | No | Groq model; defaults to `openai/gpt-oss-20b` |
| `GEMINI_API_KEY` | No | Gemini provider credential |
| `GEMINI_MODEL` | No | Gemini model; defaults to `gemini-3.5-flash-lite` |

Startup waits for MongoDB. Redis connection starts after the HTTP server begins listening; if Redis is down, the API can still start, but chat submissions fail with `503` rather than bypassing rate limiting.

## 3. HTTP routes

All routes are mounted under `/api`. Express accepts JSON bodies up to 16 KB.

### Health

`GET /api/health`

Returns:

```json
{ "status": "ok" }
```

### Authentication: `/api/auth`

| Method and path | Request | Notes |
| --- | --- | --- |
| `POST /signup` | `{ "username": "...", "email": "...", "password": "..." }` | Creates a `fan` account; returns an access token and user summary; also sets access/refresh cookies |
| `POST /login` | `{ "email": "...", "password": "..." }` | Returns an access token and user summary; also sets cookies and an Authorization response header |
| `POST /refresh-token` | Refresh cookie, `{ "refreshToken": "..." }`, or Bearer refresh token | Verifies and rotates the stored refresh token; sets new cookies |
| `POST /reset-password` | `{ "email": "...", "oldPassword": "...", "newPassword": "..." }` | Checks the old password and saves the new one |
| `GET /current-user` | Access token | Returns the authenticated account |
| `POST /logout` | Access token | Removes the user’s stored refresh token |
| `DELETE /delete-account` | Access token | Deletes the authenticated account |

The user model stores `fan`, `admin`, and `moderator` roles, with new signups defaulting to `fan`. The simulator route specifically requires `admin`. Passwords are hashed with bcrypt before storage. The response field is named `user.name`, but the request field expected by signup is `username`.

Access tokens can be sent as an HTTP-only cookie or as `Authorization: Bearer <token>`. Missing and expired access tokens have distinct error codes: `ACCESS_TOKEN_MISSING` and `ACCESS_TOKEN_EXPIRED`. Refresh tokens are rotated and compared with the currently stored token.

### Matches: `/api/matches`

| Method and path | Access | Behavior |
| --- | --- | --- |
| `GET /` | Public | Lists matches |
| `GET /:matchId` | Public | Gets match details |
| `GET /:matchId/balls?since=<seq>` | Public | Returns `{ "balls": [...] }` for deliveries with `seq > since`; `since` defaults to `0` |
| `GET /:matchId/leaderboard?limit=<n>` | Public | Returns scored predictions ranked by points; `limit` is clamped to 1–100 and defaults to 20 |
| `GET /:matchId/predictions` | Access token | Lists the caller’s predictions for the current match cycle |
| `POST /:matchId/predictions` | Access token | Submits one prediction for the current open over |
| `GET /:matchId/chat?limit=<n>&before=<date>` | Access token | Reads approved/censored chat, newest page by cursor; results are returned oldest-to-newest within the page |
| `POST /:matchId/chat` | Access token | Rate-limits, moderates, persists, and broadcasts a chat message |
| `POST /:matchId/ask` | Public | Answers using stored match facts and configured LLM providers |
| `POST /:matchId/simulate` | Admin access token | Requests one additional simulator delivery |

#### Predictions

Request body:

```json
{
  "innings": 1,
  "over": 2,
  "bucket": "0-5"
}
```

The bucket must be `"0-5"`, `"6-10"`, or `"11+"`. A prediction is accepted only for the open over. A unique MongoDB index prevents a user from predicting twice for the same match cycle, innings, and over. The simulator closes the prediction window when the over begins. When the over ends, the runs total is scored: 10 points for the exact bucket, 3 for a neighboring bucket, otherwise 0.

#### Chat

Request body:

```json
{ "text": "Great shot!" }
```

Messages are limited to 300 characters and five submissions per user per 10-second Redis window. The rate counter uses atomic Redis `INCR` plus `EXPIRE`; a message that is later blocked still consumed a rate-limit slot. Local moderation sanitizes/censors or blocks unsafe content; the LLM moderation provider is used when available. A moderation rejection returns HTTP 422. Persisted blocked messages are not included in chat history responses.

#### Ask the match

Request body:

```json
{ "question": "Who is the top scorer?" }
```

Returns `{ "answer": "..." }`. Supported statistical facts are answered from database-backed match facts. Unsupported statistics are refused rather than guessed. For other questions, an LLM answer must be marked answerable and any numeric values must appear in the supplied facts.

### Error responses

The 404 handler returns:

```json
{
  "success": false,
  "code": "NOT_FOUND",
  "message": "Route not found"
}
```

The centralized error handler returns `success: false`, a code, and a message. Internal HTTP 500 messages are generalized; client errors may include an `errors` array. Some authentication middleware errors are returned directly with their own JSON body.

## 4. WebSocket events and reconnect

The WebSocket endpoint is `/ws`. Example:

```text
ws://localhost:8000/ws?matchId=demo&since=124
```

`matchId` is required. `since` must be a non-negative integer. To recover after disconnection, reconnect with the last successfully processed `seq`; replayed balls are sent in sequence before buffered live balls. Recent history is cached in memory and older ranges fall back to MongoDB. Without `since`, no ball replay is requested by default. Add `history=innings` to request current-innings history:

```text
ws://localhost:8000/ws?matchId=demo&history=innings
```

### Event types

- `ball`: complete delivery object; includes `seq`, match/cycle, innings, over, batter/bowler, runs, wicket, and score.
- `ballCommentary`: updated AI commentary for a stored ball.
- `chatBatch`: `{ "type": "chatBatch", "messages": [...], "sampled": false, "omittedCount": 0 }`.
- `overScored`: runs for a completed over and its match/cycle coordinates.
- `inningsEnd`: innings completion and any unbowled prediction windows voided.
- `inningsSummary`: optional LLM summary and three highlights.

Chat events are buffered and sent approximately once per second. A busy batch is sampled when it contains more than 50 queued messages; the batch carries `sampled` and `omittedCount` metadata. The frontend should handle `chatBatch` as well as `ball` events.

The hub sends WebSocket ping frames every 30 seconds. A client with more than 512 KB queued in its socket buffer is closed with status `1013`; reconnect using the last processed sequence to catch up. Ball payloads are serialized once for fan-out. In-memory caches retain up to 512 recent balls per match and 1,024 serialized ball payloads.

## 5. Simulator and persistence

The simulator is in `src/simulator/`. It maintains innings, crease, score, and `lastSeq` in the `Match` document; individual deliveries are stored in `Ball`. Legal balls increment the over position, while wides/no-balls do not. The match resets for another demo cycle after both innings complete, but `lastSeq` continues increasing.

An expiring MongoDB lease on the `demo` match serializes simulator writes across instances running the updated code. The ball collection also has a unique index on `{ match, cycle, seq }`. If an insert loses a sequence collision, that attempted ball is skipped and a throttled warning is logged; it is not broadcast or used to overwrite match state. Repeated warnings mean another writer or an inconsistent persisted sequence still needs investigation.

### Main collections

- **User:** credentials (password is bcrypt-hashed), role, refresh token.
- **Match:** teams, innings scoreboard, current innings, crease state, current cycle, global last sequence, and prediction window.
- **Ball:** each delivery, sequence, batter/bowler, runs, extras, wicket, post-ball score, and commentary.
- **Prediction:** user, match cycle/innings/over, selected bucket, actual runs, points.
- **ChatMessage:** text and moderation decision.

## 6. Commentary, moderation, and match summaries

Provider order is configured in `src/service/llm.service.js`:

| Work | Primary | Fallback |
| --- | --- | --- |
| Commentary | Groq | Gemini |
| Moderation | Groq | Gemini |
| Ask the match | Gemini | Groq |
| Innings summary | Gemini | Groq |

Commentary begins as an immediate template based only on the delivery. If viewers are connected, the commentary worker sends batches of up to six balls to the LLM and updates the stored deliveries asynchronously. This avoids blocking the live ball feed. Summary generation also requires a connected viewer and validates that a summary has three highlights.

The chat LLM is supplementary to local moderation. If the LLM is unavailable, `moderateMessage` applies its fallback blocked-word list; AI moderation is therefore not a substitute for a full human moderation workflow.

## 7. Redis use and scaling boundaries

Redis currently stores only per-user chat rate-limit keys with a 10-second expiry. It is not used for match state, ball history, leaderboard storage, WebSocket Pub/Sub, or simulator leadership. The leaderboard cache and WebSocket caches are in-process.

Consequences:

- WebSocket fan-out works within one backend process. Multiple backend instances do not automatically share socket rooms or live events.
- The Mongo lease serializes simulator writes for updated instances, but it does not distribute WebSocket events between instances.
- A multi-instance production deployment still needs a shared Pub/Sub layer (for example Redis Pub/Sub), shared rate-limit behavior, and deployment-level health/leader monitoring.
- Chat remains persisted in MongoDB; batches and overload sampling affect only live WebSocket delivery.
- The leaderboard is cached in process for about three seconds.

## 8. Source layout

| Directory/file | Responsibility |
| --- | --- |
| `src/app.js` | Express app, middleware, route mounts, JSON 404/error handling |
| `src/index.js` | Database connection and server/worker/simulator lifecycle |
| `src/routes/` | HTTP route definitions and auth requirements |
| `src/controllers/` | Request validation, database operations, and responses |
| `src/models/` | Mongoose schemas and indexes |
| `src/middlewares/auth.middleware.js` | JWT verification and admin-role enforcement |
| `src/simulator/` | Demo teams, ball generation, cricket rules, simulator |
| `src/sockets/hub.js` | WebSocket rooms, replay, fan-out, chat batching, slow-client handling |
| `src/worker/commentry.worker.js` | Asynchronous commentary and innings summaries |
| `src/service/` | LLM, match facts, prediction window, simulator lease, ball persistence |
| `src/config/redis.config.js` | Redis connection and atomic chat rate limiting |
| `src/utils/` | API response/error helpers and local moderation |

## 9. Development commands

```powershell
npm install
npm run dev
npm test
```

For production-style startup, use `npm start`. Do not run multiple old and new backend processes against the same database; when changing simulator behavior, stop older instances before restarting.
