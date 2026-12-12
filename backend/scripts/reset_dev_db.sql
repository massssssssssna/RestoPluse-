-- DEV ONLY: wipe the restopulse database so you can migrate + seed again.
--   psql -U postgres -h 127.0.0.1 -f scripts/reset_dev_db.sql
DROP DATABASE IF EXISTS restopulse WITH (FORCE);
CREATE DATABASE restopulse OWNER restopulse_app ENCODING 'UTF8' TEMPLATE template0;
