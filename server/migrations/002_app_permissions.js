function papelAplicacao() {
  const nome = process.env.NODE_ENV === 'test'
    ? (process.env.TEST_DATABASE_APP_ROLE || process.env.DATABASE_APP_ROLE)
    : process.env.DATABASE_APP_ROLE;
  if (!nome || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(nome)) throw new Error('Defina DATABASE_APP_ROLE (ou TEST_DATABASE_APP_ROLE) com um identificador PostgreSQL válido.');
  return `"${nome}"`;
}

export async function up(pgm) {
  const papel = papelAplicacao();
  pgm.sql(`
    DO $$ BEGIN
      EXECUTE 'GRANT CONNECT ON DATABASE ' || quote_ident(current_database()) || ' TO ${papel}';
    END $$;
  `);
  pgm.sql(`
    GRANT USAGE ON SCHEMA public TO ${papel};
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${papel};
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${papel};
    REVOKE ALL ON TABLE pgmigrations FROM ${papel};
    REVOKE UPDATE, DELETE ON TABLE auditoria_admin FROM ${papel};
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${papel};
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${papel};
  `);
}

export async function down(pgm) {
  const papel = papelAplicacao();
  pgm.sql(`
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM ${papel};
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE USAGE, SELECT ON SEQUENCES FROM ${papel};
    REVOKE SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public FROM ${papel};
    REVOKE USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public FROM ${papel};
    REVOKE USAGE ON SCHEMA public FROM ${papel};
  `);
}
