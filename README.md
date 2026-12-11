# Hikkaduwa Optical Management System

A browser-based optical retail and practice management application built with React, TypeScript, Express, and SQLite.

Product images are stored in Supabase Storage; the rest of the application data remains in SQLite.

## Run locally

```bash
npm install
npm run dev
```

- Web application: http://localhost:5173
- API: http://localhost:4000

## Initial login

- Email: `admin@hikkaduwaoptical.lk`
- Password: `Admin@123`

These default credentials are for local development only and are seeded on a fresh non-production database. The login form does not prefill the password.

For production, set a strong `JWT_SECRET` and `INITIAL_ADMIN_PASSWORD` before starting with a new database. `INITIAL_ADMIN_EMAIL` can override the default administrator email. Production startup fails if `JWT_SECRET` is missing or a new database has no configured initial administrator password. The initial password is used only when creating the first administrator; change it after setup.

## Features

- Dashboard with live database metrics
- POS and invoice creation with automatically generated six-digit invoice numbers and admin-only number editing
- Product and inventory management
- Customer management
- Prescription records
- Optical order tracking
- Appointments
- Supplier management
- Finance and invoice history
- Employee listing
- Notifications
- Business settings
- Responsive light/dark interface

## Production build

```bash
npm run build
```

The SQLite database is stored in `data/hikkaduwa-optical.sqlite`.

## Product image storage

Apply [`supabase/migrations/20261210000000_product_images_bucket.sql`](./supabase/migrations/20261210000000_product_images_bucket.sql) to the Supabase project to create the public-read `product-images` bucket. Product image uploads are proxied through the authenticated Express API and limited to JPEG, PNG, or WebP files up to 5 MB.

Copy `.env.example` to `.env`, then set the project URL and server-only secret key:

```env
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_SECRET_KEY=YOUR_SERVER_ONLY_SECRET_KEY
SUPABASE_STORAGE_BUCKET=product-images
```

The API reads `.env` at startup. Never put the secret key in frontend code or a `VITE_` variable. Legacy JWT-based `SUPABASE_SERVICE_ROLE_KEY` values are also supported. The `products.image_url` column is added automatically to existing SQLite databases at startup. Existing products need an image uploaded from the Products page.
