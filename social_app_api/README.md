# Social App API

A REST API for a small social platform: users can sign up, sign in, create posts (draft/published), follow each other, like posts, comment, and browse a public feed. Built for the **Backend NodeJS Second Semester Examination Project**.

A single-page UI is included in [public/](public/) so the API is usable directly in a browser, not just via Postman.

## Links

- **Live app**: https://assessments-alx-course.onrender.com (API under `/api`, health check at `/api/health`)
- **GitHub**: https://github.com/damilare-d/assessments_alx_course (project lives in the `social_app_api/` folder)

> The live app runs on Render's free tier, which sleeps when idle. The first request after a quiet period can take up to a minute; the UI shows a "Server is waking up" notice when that happens.

## Screenshots

| Feed (signed in) | Feed (logged out) |
| --- | --- |
| ![Feed](docs/screenshots/feed.png) | ![Logged-out feed](docs/screenshots/logged-out-feed.png) |

| Create a post | People (following / followers) |
| --- | --- |
| ![Create a post](docs/screenshots/create-post.png) | ![People](docs/screenshots/people.png) |

| Sign up |
| --- |
| ![Sign up](docs/screenshots/sign-up.png) |

## UI features

- Sign up / sign in, with the sign-up fields shown only when creating an account
- Public feed with search (title, tag, author), sorting (newest, oldest, most liked, most commented) and pagination, visible without signing in
- Create a post as a draft, or tick **Publish immediately** to publish in one step (the UI creates the draft, then calls the publish endpoint, so the API still always creates drafts)
- My Posts with a draft/published filter, plus publish, edit and delete for your own posts
- Like/unlike, follow/unfollow, and a People page listing who you follow and who follows you
- Busy states: every action button shows a spinner and disables itself while its request runs, and page loads show a spinner

## Tech stack

- Node.js + Express
- MongoDB + Mongoose
- JWT auth (`jsonwebtoken`), password hashing (`bcryptjs`)
- `express-validator` for input validation
- Jest + Supertest + `mongodb-memory-server` for tests (no real DB needed to run the test suite)

## Getting started

### 1. Prerequisites

- Node.js 18+
- A MongoDB connection string (local MongoDB, or a free [MongoDB Atlas](https://www.mongodb.com/atlas) cluster)

### 2. Install

```bash
cd social_app_api
npm install
```

### 3. Configure environment variables

Copy `.env.example` to `.env` and fill in your values:

```bash
cp .env.example .env
```

| Variable          | Description                                    |
| ----------------- | ----------------------------------------------- |
| `PORT`            | Port the server listens on (default `5000`)     |
| `MONGO_URI`       | MongoDB connection string                       |
| `JWT_SECRET`      | Long random secret used to sign JWTs            |
| `JWT_EXPIRES_IN`  | Token lifetime (`1h`, as required)              |

### 4. Run

```bash
npm run dev     # with nodemon
# or
npm start
```

The API is served at `http://localhost:5000/api`, and the demo UI at `http://localhost:5000/`.

### 5. Run tests

Tests spin up an in-memory MongoDB instance automatically — no setup needed.

```bash
npm test
```

## Data model

**User**: `first_name`, `last_name`, `username` (unique), `email` (unique), `password` (hashed, never returned), `bio`.

**Post**: `title`, `content`, `author` (ref User), `tags` (string array), `state` (`draft` | `published`), `like_count`, `comment_count`, timestamps.

**Follow**: `follower` (ref User), `following` (ref User) — unique per pair, used to prevent duplicate follows.

**Like**: `post` (ref Post), `user` (ref User) — unique per pair, used to prevent duplicate likes.

**Comment**: `post` (ref Post), `author` (ref User), `content` (bonus feature backing `comment_count`).

## API reference

All request/response bodies are JSON. Authenticated routes expect `Authorization: Bearer <token>`.

### Auth

| Method | Route              | Auth | Description                          |
| ------ | ------------------- | ---- | ------------------------------------ |
| POST   | `/api/auth/signup`  | No   | Create an account, returns `{ user, token }` |
| POST   | `/api/auth/signin`  | No   | Sign in, returns `{ user, token }`   |
| GET    | `/api/auth/me`      | Yes  | Get the current user                 |

### Posts

| Method | Route                       | Auth      | Description |
| ------ | --------------------------- | --------- | ----------- |
| GET    | `/api/posts`                | Optional  | List **published** posts. Paginated (`page`, `limit`, default limit 20), searchable (`search` — matches title, tags, or author name/username), orderable (`sort=-like_count`, `comment_count`, `-createdAt`, etc). |
| GET    | `/api/posts/:id`            | Optional  | Get a single post with author info. Published posts are visible to everyone; drafts are only visible to their owner. |
| GET    | `/api/posts/me`             | Yes       | The current user's own posts, paginated, filterable by `?state=draft\|published`. |
| POST   | `/api/posts`                | Yes       | Create a post (always starts as `draft`). Body: `{ title, content, tags? }`. |
| PATCH  | `/api/posts/:id`            | Yes (owner) | Edit a post's title/content/tags, in either state. |
| PATCH  | `/api/posts/:id/publish`    | Yes (owner) | Move a post from `draft` to `published`. |
| DELETE | `/api/posts/:id`            | Yes (owner) | Delete a post (either state). |
| POST   | `/api/posts/:id/like`       | Yes       | Like a post (can't like the same post twice). |
| DELETE | `/api/posts/:id/like`       | Yes       | Unlike a post. |
| GET    | `/api/posts/:id/comments`   | No        | List comments on a post, paginated. |
| POST   | `/api/posts/:id/comments`   | Yes       | Comment on a post. |

### Users / follows

| Method | Route                     | Auth | Description |
| ------ | -------------------------- | ---- | ----------- |
| GET    | `/api/users/:id`           | No   | Public profile + follower/following counts. |
| POST   | `/api/users/:id/follow`    | Yes  | Follow a user (can't follow yourself or the same user twice). |
| DELETE | `/api/users/:id/follow`    | Yes  | Unfollow a user. |
| GET    | `/api/users/me/following`  | Yes  | Users the current user follows, paginated. |
| GET    | `/api/users/me/followers`  | Yes  | Users following the current user, paginated. |
| GET    | `/api/users/:id/following` | No   | Same as above for any user. |
| GET    | `/api/users/:id/followers` | No   | Same as above for any user. |

### Example: sign up and create a post

```bash
curl -X POST http://localhost:5000/api/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"first_name":"Ada","last_name":"Lovelace","username":"ada","email":"ada@example.com","password":"password123"}'

# -> { "user": {...}, "token": "..." }

curl -X POST http://localhost:5000/api/posts \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <token>" \
  -d '{"title":"Hello world","content":"My first post","tags":["intro"]}'
```

## Design notes

- **Pagination** is applied consistently via `page`/`limit` query params and a shared `pagination` response object (`total`, `page`, `limit`, `total_pages`, `has_next_page`, `has_prev_page`).
- **Search** on the public feed matches post `title`, `tags`, or the author's `username`/`first_name`/`last_name`.
- **Sorting** is restricted to an allow-list (`like_count`, `comment_count`, `timestamp`/`createdAt`) to avoid arbitrary field injection.
- **Follows** and **likes** are separate collections with a unique compound index on `(follower, following)` / `(post, user)`, which is what actually enforces "can't follow/like twice" at the database level — the app-level check is just for a friendlier error message.
- Draft posts are excluded from the public feed and return `404` (not `403`) to non-owners, so their existence isn't leaked.

## Deployment

The app reads `PORT` and `MONGO_URI` from the environment, so it works on any Node host. Suggested free-tier path:

1. **Database**: create a free cluster on [MongoDB Atlas](https://www.mongodb.com/atlas), add a database user, allow network access from anywhere (`0.0.0.0/0`) for simplicity, and copy the connection string into `MONGO_URI`. Add a database name (e.g. `/social_app_api`) before the `?` in the string.
2. **Hosting**: create a new Web Service on [Render](https://render.com) (or Railway/Fly.io) pointing at this repo. Because the repo holds several projects, set the **Root Directory** to `social_app_api`:
   - Build command: `npm install`
   - Start command: `npm start`
   - Environment variables: `MONGO_URI`, `JWT_SECRET`, `JWT_EXPIRES_IN=1h`
3. Once deployed, the UI is served at the root URL and the API at `/api`. Check `/api/health` to confirm the service is up.

A `render.yaml` blueprint is included for setup on Render. Never commit real credentials: `.env` is git-ignored, and secrets belong in the host's environment variables.

## Tests

40 tests across three suites ([auth](tests/auth.test.js), [posts](tests/posts.test.js), [users/follows](tests/users.test.js)) cover every endpoint: signup/signin validation, JWT-protected routes, post CRUD and state transitions, ownership checks, pagination/search/sort, follow/unfollow edge cases (self-follow, duplicate follow), and like/unlike (including duplicate-like prevention).
