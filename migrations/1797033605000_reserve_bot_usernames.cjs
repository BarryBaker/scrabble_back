const users = { schema: "scrabble", name: "users" };

exports.up = (pgm) => {
  // Existing accounts can log in and change their username in account settings.
  pgm.sql(`
    ALTER TABLE scrabble.users ADD CONSTRAINT users_username_not_bot
    CHECK (lower(normalize(btrim(regexp_replace(username, '[[:space:]]+', ' ', 'g')))) NOT IN (
      'mr. scrabble',
      'casual clay', 'okay owen', 'ruthless ruth',
      'blunderende bas', 'handige henk', 'meester max',
      'kezdő kálmán', 'fifikás feri', 'betűbűvész bence'
    )) NOT VALID
  `);
};

exports.down = (pgm) => {
  pgm.dropConstraint(users, "users_username_not_bot");
};
