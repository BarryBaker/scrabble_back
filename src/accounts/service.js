const { randomBytes, scrypt, timingSafeEqual } = require("node:crypto");
const { promisify } = require("node:util");
const { isDefaultGuestName, isReservedBotName } = require("../websocket/users");

const deriveKey = promisify(scrypt);
const HASH_VERSION = "scrypt-v1";
const HASH_OPTIONS = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const SALT_LENGTH = 16;
const KEY_LENGTH = 32;
const DUMMY_SALT = randomBytes(SALT_LENGTH);
const ATTEMPT_WINDOW = 60 * 1000;
const SESSION_LIFETIME = 7 * 24 * 60 * 60 * 1000;
const INCORRECT_CREDENTIALS = { error: "Incorrect username or password." };

function parseUsername(value) {
  if (typeof value !== "string" || value.length > 128) return null;
  const username = value.trim().normalize("NFC");
  return /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]{2,31}$/u.test(username) ? username : null;
}

function validateUsername(rawUsername) {
  const username = parseUsername(rawUsername);
  if (!username) {
    return { error: "Use 3–32 characters for your username, starting with a letter or number. Spaces, hyphens and underscores are allowed." };
  }
  if (isDefaultGuestName(username)) return { error: "Names like Player 1 are reserved for guests." };
  if (isReservedBotName(username)) return { error: "That username is reserved for a bot." };
  return { username };
}

function validPassword(value) {
  if (typeof value !== "string" || value.length < 8 || value.length > 256) return false;
  const length = Array.from(value).length;
  return length >= 8 && length <= 128;
}

async function hashPassword(password) {
  const salt = randomBytes(SALT_LENGTH);
  const key = await deriveKey(password, salt, KEY_LENGTH, HASH_OPTIONS);
  return `${HASH_VERSION}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

async function verifyPassword(password, hash = "") {
  const [version, saltText = "", keyText = ""] = hash.split("$");
  const salt = Buffer.from(saltText, "base64url");
  const key = Buffer.from(keyText, "base64url");
  const valid = version === HASH_VERSION && salt.length === SALT_LENGTH && key.length === KEY_LENGTH;
  const derived = await deriveKey(password, valid ? salt : DUMMY_SALT, KEY_LENGTH, HASH_OPTIONS);
  return valid && timingSafeEqual(key, derived);
}

function createAccountService(pool) {
  const attempts = new Map();
  const sessions = new Map();
  let nextAttemptSweep = 0;
  let activeAttempts = 0;

  async function checkCredentials(username, operation) {
    const now = Date.now();
    if (now >= nextAttemptSweep) {
      for (const [name, attempt] of attempts) {
        if (attempt.expires <= now) attempts.delete(name);
      }
      nextAttemptSweep = now + ATTEMPT_WINDOW;
    }

    const key = username.toLowerCase();
    let attempt = attempts.get(key);
    if (!attempt || attempt.expires <= now) {
      attempt = { count: 0, expires: now + ATTEMPT_WINDOW };
    }
    if (attempt.count >= 8 || activeAttempts >= 2) {
      return { error: "Too many account requests. Try again shortly." };
    }

    attempts.set(key, attempt);
    attempt.count++;
    activeAttempts++;
    try {
      return await operation();
    } finally {
      activeAttempts--;
    }
  }

  async function signUp({ username: rawUsername, password, confirmPassword }) {
    const { username, error } = validateUsername(rawUsername);
    if (error) return { error };
    if (!validPassword(password)) return { error: "Use 8–128 characters for your password." };
    if (password !== confirmPassword) return { error: "Passwords do not match." };

    return checkCredentials(username, async () => {
      const { rows } = await pool.query(`
        INSERT INTO scrabble.users (username, password_hash)
        VALUES ($1, $2)
        ON CONFLICT (lower(username)) DO NOTHING
        RETURNING id::text AS id, username
      `, [username, await hashPassword(password)]);
      return rows[0] ? { account: rows[0] } : { error: "That username is already taken." };
    });
  }

  async function logIn({ username: rawUsername, password }) {
    const username = parseUsername(rawUsername);
    if (!username || !validPassword(password)) return INCORRECT_CREDENTIALS;

    return checkCredentials(username, async () => {
      const { rows } = await pool.query(`
        SELECT id::text AS id, username, password_hash
        FROM scrabble.users
        WHERE lower(username) = lower($1)
      `, [username]);
      const { id, password_hash: hash } = rows[0] ?? {};
      if (!(await verifyPassword(password, hash))) return INCORRECT_CREDENTIALS;
      // Hash verification yields to other requests, including account updates.
      const current = (await pool.query(`
        SELECT id::text AS id, username
        FROM scrabble.users
        WHERE id = $1 AND password_hash = $2
      `, [id, hash])).rows[0];
      return current ? { account: current } : INCORRECT_CREDENTIALS;
    });
  }

  async function updateAccount(id, { username: rawUsername, currentPassword, password, confirmPassword }) {
    const { username, error } = validateUsername(rawUsername);
    if (error) return { error };

    const changingPassword = password !== undefined;
    const incorrectPassword = { error: "Incorrect current password." };
    if (changingPassword) {
      if (!validPassword(password)) return { error: "Use 8–128 characters for your password." };
      if (password !== confirmPassword) return { error: "Passwords do not match." };
      if (!validPassword(currentPassword)) return incorrectPassword;
    }

    return checkCredentials(`account:${id}`, async () => {
      const current = (await pool.query(`
        SELECT username, password_hash
        FROM scrabble.users
        WHERE id = $1
      `, [id])).rows[0];
      if (changingPassword && !(await verifyPassword(currentPassword, current?.password_hash))) {
        return incorrectPassword;
      }
      if (!current) return { error: "The server could not load that account." };
      if (!changingPassword && username === current.username) {
        return { error: "Change your username or enter a new password." };
      }

      try {
        // Keep the update conditional on the account snapshot read above.
        const { rows } = await pool.query(`
          UPDATE scrabble.users
          SET username = $2, password_hash = COALESCE($3, password_hash)
          WHERE id = $1 AND username = $4 AND password_hash = $5
          RETURNING id::text AS id, username
        `, [id, username, changingPassword ? await hashPassword(password) : null,
          current.username, current.password_hash]);
        const account = rows[0];
        if (!account) return { error: "Your account changed while saving. Try again." };

        for (const session of sessions.values()) {
          if (session.account.id === account.id) session.account = account;
        }
        return { account };
      } catch (error) {
        if (error.code === "23505" && error.constraint === "users_username_lower_key") {
          return { error: "That username is already taken." };
        }
        throw error;
      }
    });
  }

  async function hasUsername(username) {
    const { rows } = await pool.query(`
      SELECT 1 FROM scrabble.users WHERE lower(username) = lower($1)
    `, [username]);
    return rows.length > 0;
  }

  function startSession(account) {
    const token = randomBytes(32).toString("base64url");
    const timeout = setTimeout(() => sessions.delete(token), SESSION_LIFETIME).unref();
    sessions.set(token, { account, timeout });
    return token;
  }

  function resumeSession(token) {
    return sessions.get(token)?.account;
  }

  function endSession(token) {
    clearTimeout(sessions.get(token)?.timeout);
    sessions.delete(token);
  }

  return { signUp, logIn, updateAccount, hasUsername, startSession, resumeSession, endSession };
}

module.exports = { createAccountService };
