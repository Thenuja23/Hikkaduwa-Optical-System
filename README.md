# Hikkaduwa Optical Management System

A browser-based optical retail and practice management application built with React, TypeScript, Express, and SQLite.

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
- POS and invoice creation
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
