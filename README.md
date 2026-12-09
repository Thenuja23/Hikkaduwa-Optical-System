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

Change this password and set `JWT_SECRET` before production use.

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
