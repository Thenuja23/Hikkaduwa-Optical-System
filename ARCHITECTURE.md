# Architecture

- `src/` contains the responsive React interface.
- `server.ts` contains API routes, authentication, validation boundaries, and SQLite access.
- `data/hikkaduwa-optical.sqlite` stores application records with foreign-key enforcement and WAL journaling.
- JWT protects API routes after login.
- bcrypt stores password hashes.
- SQLite transactions protect invoice and inventory updates.

Before internet deployment, configure HTTPS, rotate the JWT secret, replace the initial administrator password, and establish external database backups.
