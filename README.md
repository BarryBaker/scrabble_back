# Scrabble server

The Node.js backend for the Vue frontend in the sibling `scrabble-game`
directory. It serves the lobby over HTTP and runs multiplayer and solo
games over WebSockets in English, Dutch, and Hungarian. [Live demo](https://poetic-zuccutto-9db83c.netlify.app/).

## Run locally

Install the Hunspell CLI and use Node.js 20.19 or a newer supported Node.js
release. Run these commands from this repository.

```sh
npm ci
npm start
```

The server listens on port 3000 by default. Set `PORT` to change it.
Run `npm test` to check the bot, word validation, and WebSocket room flow.

## Developer guides

- [Backend structure and game flow](docs/backend.md) covers the request path,
  shared turn handling, behavior changes, and a plan for recording sessions and
  games in PostgreSQL.
- [Game languages and dictionaries](docs/languages.md) explains the English and
  Dutch DAWG caches, the Hungarian binary index, and how to add or remove a
  language.

## Local PostgreSQL

Run the API and PostgreSQL from `scrabble-server` with Docker Compose. The API
listens on `127.0.0.1:3000`, which the Vue development server uses. PostgreSQL
listens on `127.0.0.1:5434` and stores accounts in a named volume.

For a fresh checkout, copy `.env.example` to `.env` and fill in both passwords
before starting the container. `openssl rand -hex 24` can generate each password.
Docker uses `POSTGRES_PASSWORD` to initialize its admin account. The Node database
commands use `SCRABBLE_DB_PASSWORD` to log in as `scrabble_app`. These initial
passwords are applied when the volume is first created.

```sh
docker compose up -d --build --wait
docker compose exec -T scrabble-server npm run db:check
```

The API applies pending migrations before it accepts connections. The first
run initializes `scrabble.users` with an ID, username, password hash, and
default language. New accounts store English (`en_GB`) for future use. The
check verifies the table and writes and reads a temporary row.

To run the Node process on the host against the Docker database, start only
PostgreSQL and run `npm start`. The server uses `SCRABBLE_DB_PASSWORD` from
`.env` to connect to `127.0.0.1:5434`. A server started without database
configuration runs in guest mode. `docker compose stop` keeps the database
volume for the next run.

## Deploy with PostgreSQL

When connecting a Railway or VPS database, provision PostgreSQL and set
`DATABASE_URL` on the API service. The database role needs permission to create
the migration table, schema, and schema objects. On the first configured
startup, the same Docker image applies the migrations before serving traffic.
Use the HTTPS/WSS endpoint for the deployed frontend. [Railway PostgreSQL setup](https://docs.railway.com/databases/postgresql).
