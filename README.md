# Isra Spices — Desktop-Grade Billing, Inventory & Double-Entry Accounting ERP

Built for **Isra Spices** (Idukki, Kerala, India) — wholesale and retail spice trading operations.

## Architecture
- **Frontend:** Next.js 14 (App Router), React, TypeScript, Tailwind CSS, Lucide Icons, Recharts
- **Backend:** Express.js REST API (`backend/src`) with Zod validation and atomic Prisma transactions (`prisma.$transaction`)
- **Database:** SQLite (`backend/prisma/dev.db`) via Prisma ORM (zero-config local laptop setup, portable to PostgreSQL/MySQL)

## Quick Start (Laptop Setup)

1. **Install all dependencies (root, backend, frontend):**
   ```bash
   npm run install:all
   ```
2. **Push the Prisma schema to SQLite:**
   ```bash
   npm run db:push
   ```
3. **Seed Chart of Accounts, Kerala Spices & Sample Double-Entry Transactions:**
   ```bash
   npm run db:seed
   ```
4. **Launch Backend API (port 4000) + Next.js Frontend (port 3000) together:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) in your browser.

## Desktop Keyboard Shortcuts
- `Alt + S` — New Sales Invoice
- `Alt + P` — New Purchase Invoice
- `Alt + R` — Receive Customer Payment
- `Alt + V` — Pay Supplier (Purchase Payment)
- `Alt + E` — Record Business Expense
- `Alt + D` — Record Owner Drawing (Fund Withdrawal)
- `Esc` — Close active modal/drawer

## Double-Entry Chart of Accounts
| Code | Account | Type | Normal Balance |
|------|---------|------|----------------|
| 1000 | Cash in Hand | ASSET | DEBIT |
| 1010 | Bank / UPI Account | ASSET | DEBIT |
| 1100 | Accounts Receivable | ASSET | DEBIT |
| 1200 | Inventory Asset | ASSET | DEBIT |
| 1300 | Input GST Receivable | ASSET | DEBIT |
| 2000 | Accounts Payable | LIABILITY | CREDIT |
| 2100 | Output GST Payable | LIABILITY | CREDIT |
| 3000 | Owner Capital | EQUITY | CREDIT |
| 3100 | Owner Drawings | EQUITY | DEBIT |
| 4000 | Sales Revenue | REVENUE | CREDIT |
| 5000 | Cost of Goods Sold | EXPENSE | DEBIT |
| 5100 | Operating Expenses | EXPENSE | DEBIT |
