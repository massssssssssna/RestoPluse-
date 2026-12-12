-- Run ONCE as the postgres superuser (it only creates the role + empty database):
--   psql -U postgres -h 127.0.0.1 -v app_password="'your-password'" -f scripts/create_database.sql
-- Put the same password in backend/.env as DB_PASSWORD.
-- The app role is deliberately NOT a superuser, so FORCE ROW LEVEL SECURITY applies to it.

CREATE ROLE restopulse_app LOGIN PASSWORD :app_password NOSUPERUSER NOCREATEROLE CREATEDB;
CREATE DATABASE restopulse OWNER restopulse_app ENCODING 'UTF8' TEMPLATE template0;
