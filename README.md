# Krikbuzz Live Backend

Node.js/Express API for the Krikbuzz Live cricket demo. It stores users, matches, deliveries, predictions, and chat in MongoDB; streams live match events over WebSockets; and uses Groq/Gemini for optional commentary, moderation, match questions, and innings summaries.

For the detailed architecture, route behavior, event formats, and operational notes, see [BACKEND_EXPLANATION.md](./backent/BACKEND_EXPLANATION.md).

## Requirements

- Node.js 18 or newer (built-in `fetch` and `AbortSignal.timeout` are used).
- MongoDB.
- Redis for chat rate limiting.
- Optional: Groq and Gemini API keys for AI features.

## Install and run

From the `backend` directory:

```powershell
npm install
npm run dev
```

For a non-watch process:

```powershell
npm start
```

The default HTTP port is `8000`. The backend connects to MongoDB before listening, then starts Redis, the commentary worker, WebSocket handling, and the demo simulator.

Run the available checks with:

```powershell
npm test
```

## Configuration

Create a local `.env` file in this directory. Do not commit real credentials.

```dotenv
# HTTP server
PORT=8000
CORS_ORIGIN=http://localhost:5173

# MongoDB database name is appended by the application as /krikbuzzlive
MONGODB_URI=mongodb://127.0.0.1:27017

# JWT signing secrets: use long, random, distinct values
ACCESS_TOKEN_SECRET=replace-with-a-long-random-secret
REFRESH_TOKEN_SECRET=replace-with-a-different-long-random-secret
ACCESS_TOKEN_EXPIRES_IN=15m
REFRESH_TOKEN_EXPIRES_IN=7d

# Redis (required for chat rate limiting)
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
REDIS_PASSWORD=

# AI providers (optional; configure one or both)
GROQ_API_KEY=
GROQ_MODEL=openai/gpt-oss-20b
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.5-flash-lite
```

`MONGODB_URI` should contain the MongoDB server URI without a database name at the end; the application appends `/krikbuzzlive`. For a hosted MongoDB deployment, use the provider’s connection URI and keep credentials private.

Access-token signing defaults to `1d` if `ACCESS_TOKEN_EXPIRES_IN` is omitted; refresh-token signing defaults to `7d`. Login/signup cookies have a 15-minute and 7-day lifetime respectively. Set the access-token expiry explicitly if you want it to match the access-cookie lifetime.

Chat requests return `503` if Redis is not connected because the server will not accept chat without its rate limiter. Redis currently stores only short-lived rate-limit counters.

AI calls are optional. Commentary has template text even when no AI provider is available. Ask and summary behavior may be unavailable without a configured provider.

## API overview

All routes use the `/api` prefix. Protected routes accept either an access-token cookie or:

```http
Authorization: Bearer <access-token>
```

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Health check |
| `POST` | `/api/auth/signup` | Public | Create a fan account |
| `POST` | `/api/auth/login` | Public | Sign in |
| `POST` | `/api/auth/refresh-token` | Refresh token | Rotate access and refresh tokens |
| `POST` | `/api/auth/reset-password` | Public route | Change password using email, old password, and new password |
| `GET` | `/api/auth/current-user` | Access token | Get the current account |
| `POST` | `/api/auth/logout` | Access token | Log out |
| `DELETE` | `/api/auth/delete-account` | Access token | Delete the current account |
| `GET` | `/api/matches` | Public | List matches |
| `GET` | `/api/matches/:matchId` | Public | Get match details |
| `GET` | `/api/matches/:matchId/balls?since=0` | Public | Get balls with a sequence greater than `since` |
| `GET` | `/api/matches/:matchId/leaderboard` | Public | Get the leaderboard; optional `limit` (1–100) |
| `GET` | `/api/matches/:matchId/predictions` | Access token | Get the signed-in fan’s predictions |
| `POST` | `/api/matches/:matchId/predictions` | Access token | Submit a prediction for the open over |
| `GET` | `/api/matches/:matchId/chat` | Access token | Read approved/censored messages; optional `limit` and `before` |
| `POST` | `/api/matches/:matchId/chat` | Access token | Submit a moderated chat message |
| `POST` | `/api/matches/:matchId/ask` | Public | Ask a question about stored match data |
| `POST` | `/api/matches/:matchId/simulate` | Admin access token | Simulate one ball manually |
| WebSocket | `/ws?matchId=demo&since=<seq>` | Public | Receive live balls and replay missed balls |

The always-running demo match uses `matchId=demo`.

### Example requests

Signup currently expects `username`, `email`, and `password`:

```json
{
  "username": "cricketfan",
  "email": "fan@example.com",
  "password": "a-long-password"
}
```

Login expects:

```json
{
  "email": "fan@example.com",
  "password": "a-long-password"
}
```

Prediction body:

```json
{
  "innings": 1,
  "over": 1,
  "bucket": "6-10"
}
```

Allowed buckets are `"0-5"`, `"6-10"`, and `"11+"`. Chat uses `{ "text": "..." }`; Ask uses `{ "question": "..." }`.

> **Signup contract note:** the current backend uses `username` in the request, while some earlier API descriptions used `name`. The response exposes the username as `user.name`. Use `username` when calling the current implementation.

## WebSocket quick start

Connect to:

```text
ws://localhost:8000/ws?matchId=demo&since=0
```

Set `since` to the last ball sequence your client processed to replay missed balls before live messages. A normal ball is a JSON object with `"type": "ball"` and an increasing `"seq"`. Chat is delivered in a `chatBatch` message rather than one WebSocket message per chat post. See [BACKEND_EXPLANATION.md](./backent/BACKEND_EXPLANATION.md#websocket-events-and-reconnect) for message types and reconnect details.

## Important operating notes

- The demo simulator writes to MongoDB under `matchId=demo`. A short-lived MongoDB lease serializes simulator writes across updated backend instances. Stop older backend processes when deploying the lease change.
- Ball sequences increase across demo cycles and are protected by a unique MongoDB index. A duplicate sequence is skipped and logged as a warning rather than being broadcast as a second ball.
- WebSocket rooms and their caches are process-local. Redis Pub/Sub is not configured, so multiple API instances do not share live WebSocket broadcasts.
- The backend uses secure, HTTP-only, `SameSite=None` auth cookies. Browsers generally require HTTPS for these cookies; local development can use the bearer token returned by signup/login.
- See the detailed guide for current limits and recommended frontend behavior.
