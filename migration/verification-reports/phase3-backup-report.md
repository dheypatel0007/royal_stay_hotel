# ROYAL STAY HOTEL — Phase 3 Backup & Data Migration Report

- **Timestamp:** 2026-12-11
- **Target Supabase Project:** `xsidjoaswwawbckiydjj` (`https://xsidjoaswwawbckiydjj.supabase.co`)
- **Snapshot Directory:** `migration/mongodb-export/backup-2026-12-11T08-24-24-696Z`

## 1. Source Backup Status
- **Local Store (`server/data/db/`):** Exported cleanly with SHA-256 checksums for all 15 collections (`users`: 4, `hotelSettings`: 1, `rooms`: 12, `backups`: 2, `activityLogs`: 4, all operational collections: 0 post-sample-cleanup). Password hashes were omitted from the migration JSON export.
- **MongoDB Atlas Direct Check (`MONGODB_URI`):** Attempted with `BypassSandbox: true`; DNS SRV lookup failed from this workstation (`querySrv ECONNREFUSED _mongodb._tcp.royalstaycluster.tqrncgh.mongodb.net`). Pre-cleanup Atlas and local snapshots remain preserved in `server/backups/pre-cleanup-atlas-20261210-120000/` and `server/backups/pre-cleanup-local-20261210-120000/`. If any new records were written exclusively to Atlas on Render since `2026-12-10`, run `node migration/migration-scripts/export-and-backup.mjs` from a network where MongoDB Atlas SRV DNS resolves, then run `node migration/migration-scripts/migrate-to-supabase.mjs --emit-sql <file.sql>`.

## 2. Migrated Record Counts (Verified in PostgreSQL)
| Entity / Table | Source Count | PostgreSQL Count | `id_migration_map` Rows |
| --- | --- | --- | --- |
| `hotel_settings` | 1 | 1 | 1 |
| `public_hotel_info` (trigger projection) | — | 1 | — |
| `room_types` (`STANDARD_NON_AC`, `STANDARD_AC`) | — | 2 | — |
| `rooms` (`101–102` Non-AC ₹1600, `103–112` AC ₹2400) | 12 | 12 | 12 |
| `backup_records` | 2 | 2 | 2 |
| `audit_logs` | 4 | 4 | 4 |
| `customers`, `customer_documents`, `bookings`, `service_charges`, `transactions`, `invoices`, `cash_registers`, `recurring_expenses`, `expenses`, `housekeeping_tasks` | 0 | 0 | 0 |
| **Total Mapped MongoDB ObjectIds** | **19** | **19** | **19** |

## 3. Staff Accounts (Handled in Phase 4 Auth Migration)
4 existing staff identities exist in `users.json` (`admin` ADMIN, `reception` RECEPTIONIST, `housekeep` HOUSEKEEPING, `account` ACCOUNTANT). Password hashes are not copied into PostgreSQL profile tables; these identities map to `auth.users` + `public.staff_profiles` in Phase 4.
