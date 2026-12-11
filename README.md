Multiplayer Online Scrabble Game

Live Demo: https://poetic-zuccutto-9db83c.netlify.app/

Project Description

This is a fully functional multiplayer online Scrabble game that allows users to create or join game rooms, play turns, and validate words using the Hunspell library. The game supports different languages for word validation, including English, Hungarian, and Dutch, ensuring a localized experience for players. The project incorporates real-time interactions through WebSocket communication, enabling seamless gameplay.

Features

    •	Multiplayer Support: Create and join game rooms with varying player capacities.
    •	Real-time Gameplay: WebSocket server enables smooth, real-time gameplay interactions.
    •	Word Validation: Utilizes Hunspell for robust word validation across multiple languages.
    •	Custom Game Settings: Set room names and player limits for tailored game experiences.
    •	Reconnect Feature: Allows players to reconnect and continue a game if they lose connection.

Technologies Used

    •	Frontend: Vue.js
    •	Backend: Node.js with WebSocket for real-time interaction
    •	Language Processing: Hunspell for word validation
    •	Deployment:
    •	Frontend: Netlify
    •	Backend: Dockerized server, deployable on platforms such as Railway

## Hungarian solo play

Select **Hungarian** under **Quick Play vs Computer**. The server uses a
compressed prefix index of Magyar Ispell word forms. It searches only the
prefixes that can be built with the rack and board and treats tiles such as
`GY` and `SZ` as one square.

The index includes playable dictionary entries up to 15 tiles, forms with one
affix up to 10 tiles, and forms with multiple affixes up to seven tiles. The
generator checks candidate spellings with the same Hunspell dictionary used
for player turns. In Hungarian games, every two-tile word must contain a vowel.
The bounds keep the index compact and leave some longer
inflections and productive compounds outside the bot's vocabulary.

The server loads the supplied index on the first Hungarian bot turn. To
regenerate it after changing `hunspell_dictionaries/hu_HU.aff` or
`hunspell_dictionaries/hu_HU.dic`, install the Hunspell CLI and run
`npm run build:hu-lexicon`. Run `npm test` for bot and move validation tests.

The index is derived from Magyar Ispell 1.8.1 by László Németh and Ferenc
Godó. The source dictionaries are included in `hunspell_dictionaries/` and
the index can be rebuilt with `scripts/build-hungarian-index.js`.
[Magyar Ispell source](https://github.com/laszlonemeth/magyarispell)
and [Mozilla Public License 2.0](https://www.mozilla.org/en-US/MPL/2.0/).

## Local PostgreSQL

Run the database commands from `scrabble-server` with Node.js 20.19 or a newer
supported Node.js release.
Docker Compose starts a dedicated PostgreSQL 16 instance on `127.0.0.1:5434`.
Its named volume keeps the `scrabble` database between restarts.

For a fresh checkout, copy `.env.example` to `.env` and fill in both passwords
before starting the container. `openssl rand -hex 24` can generate each password.
Docker uses `POSTGRES_PASSWORD` to initialize its admin account. The Node database
commands use `SCRABBLE_DB_PASSWORD` to log in as `scrabble_app`. These initial
passwords are applied when the volume is first created.

```sh
npm ci
docker compose up -d --wait postgres
npm run db:migrate
npm run db:check
```

The migration creates the `scrabble` schema. The check writes and reads a
temporary row. Set `DATABASE_URL` in the backend environment to use a different
database. Run migrations explicitly against the intended database.

Guest gameplay runs through `npm start` and can run with PostgreSQL stopped.
Use `docker compose stop postgres` to stop the local database and keep its volume.
