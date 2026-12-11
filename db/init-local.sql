\getenv app_password SCRABBLE_DB_PASSWORD

CREATE ROLE scrabble_app LOGIN PASSWORD :'app_password';
ALTER DATABASE scrabble OWNER TO scrabble_app;
REVOKE CONNECT ON DATABASE scrabble FROM PUBLIC;
