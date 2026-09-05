-- Credenciais sintéticas, válidas somente no container efêmero do job.
CREATE ROLE bloquinho_ci_migrator LOGIN PASSWORD 'ci-migration-temporary' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE ROLE bloquinho_ci_app LOGIN PASSWORD 'ci-app-temporary' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE DATABASE bloquinho_ci_test OWNER bloquinho_ci_migrator TEMPLATE template0 ENCODING 'UTF8';
REVOKE CONNECT, TEMPORARY ON DATABASE bloquinho_ci_test FROM PUBLIC;
GRANT CONNECT ON DATABASE bloquinho_ci_test TO bloquinho_ci_migrator, bloquinho_ci_app;
\connect bloquinho_ci_test
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO bloquinho_ci_migrator;
