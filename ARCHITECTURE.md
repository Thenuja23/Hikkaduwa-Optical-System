# Architecture

- `src/` contains the responsive React interface.
- `server.ts` contains API routes, authentication, validation boundaries, and SQLite access.
- `data/hikkaduwa-optical.sqlite` stores application records with foreign-key enforcement and WAL journaling.
- Supabase Storage stores product images in the public-read `product-images` bucket; authenticated uploads are proxied by the API using a server-only service-role key.
- JWT protects API routes after login.
- bcrypt stores password hashes.
- SQLite transactions protect invoice and inventory updates.

Before internet deployment, configure HTTPS, rotate the JWT secret, replace the initial administrator password, and establish external database backups.
Configure `SUPABASE_URL` and `SUPABASE_SECRET_KEY` in the API server environment and apply the product-image bucket migration before accepting product uploads. Local development settings can be loaded from an ignored `.env` file.
