# Bloquinho

Bloquinho is an independent web app that helps Brazilian microentrepreneurs and small service businesses manage daily operations. Built around workflows common in refrigeration and appliance repair, it brings customer records, work orders, stock, purchases, sales, and payment tracking into one place.

The app is in an operational pilot and has a Brazilian Portuguese interface. Access is invitation-based.

[Open Bloquinho](https://bloquinhoapp.onrender.com/)

## What you can do with Bloquinho

- **Run service jobs.** Register a customer and their equipment, schedule an appointment, and record labor, parts, and technical notes. Complete the work order, issue a warranty, and track partial or full payments.
- **Manage stock and sales.** Keep a catalog of parts, materials, and equipment for resale. Confirm incoming purchases, reserve items for a sale, and record the stock withdrawal when the sale is completed.
- **See what was earned and what was paid.** The dashboard shows completed work, money received, outstanding balances, and expenses. Work order completion and payment are recorded as separate events.
- **Reconcile account activity.** Import OFX or CSV statements, preview transactions, and confirm suggested links to business records. An optional Mercado Pago OAuth connection retrieves the account's *Dinheiro em conta* settlement report for reconciliation.
- **Manage company data.** Reuse shared reference records and export an operational JSON backup or preview a legacy backup import.

## Interface walkthrough

### Service Jobs (Atendimentos)

Search by customer, work order, or service and filter jobs by status. Register new service jobs, create sales, and prepare company-owned equipment for resale. Saving a sale reserves items, completing it records the stock withdrawal, and payments are recorded separately. |

![Bloquinho service jobs screen](docs/screenshots/service-jobs.jpeg)

### Customers (Clientes)

Add, edit, and search customer records by name or phone. See each customer's work order count and most recent job for the active company. |

![Bloquinho customers screen](docs/screenshots/customers.jpeg)

### Product Catalog (Peças e materiais)

Add and edit parts, materials, and equipment for resale. Search by name, code, or manufacturer, filter by type and status, and view reference costs and suggested prices. |

![Bloquinho product catalog screen](docs/screenshots/product-catalog.jpeg)

### Purchases (Compras)

Draft purchases, confirm receipt of goods, and review purchase history. Record payments separately, enter opening stock, and enable stock controls that prevent reservations when stock is insufficient. |

![Bloquinho purchases screen](docs/screenshots/purchases.jpeg)

### Reconciliation (Conciliação)

Choose a bank account, preview an OFX or CSV import, review suggested matches, and confirm each link. Filter imported activity by date or connect Mercado Pago to retrieve its settlement report. |

![Bloquinho reconciliation screen](docs/screenshots/reconciliation.jpeg)

### Reference Data (Cadastros)

Maintain expense categories, suppliers, equipment types, brands and models, payment methods and fees, and bank accounts. |

![Bloquinho reference data screen](docs/screenshots/reference-data.jpeg)

### Profile and Settings (Perfil e configurações)

Update business details, configure the feedback message and warranty terms, access backup and recovery, view the pilot plan, and sign out. |

![Bloquinho profile settings screen](docs/screenshots/profile-settings.jpeg)

## Technology

- **Frontend** — React, React Router, and Vite, with an installable progressive web app for supported browsers.
- **Backend** — Node.js and Express, with server-side rules for work orders, inventory, payments, and imports.
- **Database** — PostgreSQL, with versioned migrations and a dedicated runtime role.
- **Access** — Company-scoped records, server-managed sessions with HTTP-only cookies, CSRF protection, and mandatory MFA for administrators.

## Run locally

1. Install Node.js 24 LTS and provision PostgreSQL. Use a limited role for the API and a separate migration role. The [database and operations guide](docs/BANCO-E-OPERACAO.md) covers provisioning.
2. Copy [`.env.example`](.env.example) to `.env`. Set the database URLs and role, and generate the application secrets described in the example file.
3. Install dependencies, apply migrations, and start the app.

```sh
npm ci
npm run migrate
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). Vite proxies `/api` to the Express server at `http://127.0.0.1:3000` by default.

Create the first administrator with an explicit name and email, then follow the activation and MFA flow. With the local email provider, development invitations are written to `.local/mailbox/`.

```sh
npm run admin:bootstrap -- --nome "Admin Name" --email "admin@example.com"
```

| Command | Purpose |
| --- | --- |
| `npm run migrate:status` | Check the migration status. |
| `npm test` | Run the test suite. |
| `npm run test:integration` | Run PostgreSQL integration tests against a dedicated test database. |
| `npm run build` | Generate the production frontend in `dist/`. |

Configure `TEST_DATABASE_URL`, `TEST_MIGRATIONS_DATABASE_URL`, and `TEST_DATABASE_APP_ROLE` before running PostgreSQL tests. For hosting, Express serves the built frontend and API on the same origin. See the [hosting guide](docs/HOSPEDAGEM.md) and [Render and Supabase setup](docs/RENDER-SUPABASE.md) for production configuration. The [operating guide](docs/OPERACAO-MVP.md) covers service orders, payments, and backups. These guides are written in Portuguese.

## Roadmap

Future work includes exploring AI integrations that reduce manual data entry for microentrepreneurs. Potential uses include drafting work order notes from a technician's description and suggesting expense categories for the owner to review. These are planned directions for future development.
