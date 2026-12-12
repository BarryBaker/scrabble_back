const users = { schema: "scrabble", name: "users" };

exports.up = (pgm) => {
  pgm.addConstraint(users, "users_username_not_default_guest", {
    check: "username !~* '^player +[0-9]+$'",
  });
};

exports.down = (pgm) => {
  pgm.dropConstraint(users, "users_username_not_default_guest");
};
