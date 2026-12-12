function nameKey(username) {
  return username.normalize("NFC").toLowerCase();
}

function isDefaultGuestName(username) {
  return /^player +[0-9]+$/i.test(username);
}

function createGuest(occupiedNames) {
  const usernames = new Set();
  for (const name of occupiedNames) usernames.add(nameKey(name));

  let number = 1;
  while (usernames.has(`player ${number}`)) number++;
  return { type: "guest", username: `Player ${number}` };
}

function publicUser({ type, username }) {
  return { type, username };
}

module.exports = { createGuest, isDefaultGuestName, nameKey, publicUser };
