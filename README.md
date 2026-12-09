# ROYAL STAY HOTEL — Hotel Reception Management System

A desktop-friendly full-stack hotel reception management system built with **React.js**, **Tailwind CSS**, **Node.js**, **Express.js**, and **MongoDB Atlas** (with automatic persistent local fallback when `MONGODB_URI` is not yet configured).

## Quick Start (Windows Desktop)

1. **Configure MongoDB Atlas (Optional / Production):**
   Open [server/.env](server/.env) and set your MongoDB Atlas connection string:
   ```env
   MONGODB_URI=mongodb+srv://<user>:<password>@cluster.mongodb.net/royal_stay_hotel?retryWrites=true&w=majority
   DB_MODE=auto
   ```
   If `MONGODB_URI` is left blank, the application automatically persists all 11 collections locally in `server/data/db/` so the desk can operate immediately even offline.

2. **Run Development Mode (API + Frontend):**
   ```powershell
   npm run dev
   ```
   - Frontend: `http://localhost:5173`
   - Backend API: `http://localhost:5000`

3. **Run Single-Server Production Mode:**
   ```powershell
   npm run build
   npm start
   ```
   Then open `http://localhost:5000` in Chrome/Edge on the reception desktop.

4. **Run Automated End-to-End Tests:**
   ```powershell
   npm test
   ```

## Default Staff Accounts (Password: `royal123`)

| Role | Username | Permissions |
| --- | --- | --- |
| **ADMIN** | `admin` | Full access: hotel profile settings, logo, staff accounts, backups, rooms, finance |
| **RECEPTIONIST** | `reception` | Customers, bookings, walk-ins, check-in, check-out, billing, payments, register |
| **ACCOUNTANT** | `accountant` | Payments, transactions, refunds, invoices, reception register, cash report |
| **HOUSEKEEPING** | `housekeeping` | Room status & housekeeping queue updates (`Dirty`, `Cleaning`, `Clean`, `Maintenance`) |

## Keyboard Shortcuts
- `Ctrl + N` — Open New Booking
- `Ctrl + F` — Quick Search Customer
- `Ctrl + P` — Billing / Print Invoice
