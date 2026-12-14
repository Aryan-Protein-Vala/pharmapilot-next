# PharmaPilot deployment and operations

## Deploying to multiple clients

Sell a managed private workspace. Deploy the same tagged application release for every client and give each pharmacy its own URL, small VM, database volume, machine and app credentials, and encrypted backup destination. The client owns its store data and can take a database export at exit. Maintain one codebase and roll out each release to a staging instance first.

Use a distinct, lowercase `ERP_INSTANCE_ID` per client. The app records it in the store database and fails readiness if a later deployment tries to open that database using another client’s ID. The ID catches accidental volume mix-ups. The VM, access policy and permissions provide the isolation. A client keeps the same ID during updates and recovery.

### Client handoff

1. Agree on onboarding, monthly hosting and support charges, support hours, incident contacts, backup frequency, recovery objectives, and how the client gets their data back. Use an account or hosting project you can hand over, and agree who owns the hosting bill and who can access the server.
2. Set up their URL and invite their named staff accounts through the access provider. Send the URL and share each staff member’s individual app credentials through a password manager. Give the client a short handover session covering stock receipt, a test bill and return, day close, and whom to contact.
3. Load actual shop details, staff-approved item metadata and stock. Have the pharmacy approve opening stock and balances and sign off the printer, scanner, payment setup, and GST workflow before relying on them. Use a separate staging database for staff training with sensitive fields removed.
4. Keep a record of each client’s URL, deployment ID, release version, backup location, restore test and access owner. Preserve each client’s data and credentials independently. Use a maintenance window for updates and monitor readiness, disk capacity, and backup failures.

The workspace owner is configured through server secrets and creates, disables, and resets staff accounts from Staff access. Staff can operate POS, inventory and purchases. Store Settings, accounting, migration, tax and compliance areas are owner-only. The workspace uses individual sessions, but existing transaction rows still do not provide comprehensive per-operator attribution. Use the external identity gateway for MFA where required. Agree data processing, access, retention, incident response and deletion obligations with the client. [India Digital Personal Data Protection Rules](https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa?pageTitle=Digital-Personal-Data-Protection-Rules-2025%C3%AF%C2%BF%C2%BC)

### Data layout

- **Store database** holds the pharmacy’s items, batches, purchases, invoices and accounts. Hosted deployments use an isolated PostgreSQL database per pharmacy. The local or Compose setup can use SQLite on persistent local SSD.
- **Reference catalog** holds the licensed medicine export in a separate indexed SQLite file. Build it from CSV, publish the file as one versioned snapshot, and let the server return up to 25 matches per page. Reference records do not create stock, invoices, rates or drug classifications. Review actual pack sizes, classifications and tax fields in the store's item master before dispensing.
- **Expansion** begins with load tests against actual store traffic and data. For independent pharmacies, give each store its own database and access boundary, with a shared reference catalog if required. Multi-branch inventory and cross-store reporting would require their own design and a separate access model.

The local public Indian Medicine Dataset snapshot contains 253,950 distinct reference records and occupies about 114 MiB. It is an indicative source for search and onboarding. Use a source approved for the store and verify product details against actual stock. Actual size depends on the source columns, record lengths and indexes. Size the deployment using the real export and allow enough space for the active catalog, an incoming replacement, and backups.

## Vercel deployment

Connect the Vercel project to the release branch. In Supabase, use **Connect → Session pooler** for port `5432`. **Connect → Transaction pooler** on port `6543` is also supported and is Supabase’s recommended option for serverless deployments when available. Use the URI from the selected mode and replace its password placeholder with the percent-encoded database password. Use a separate Supabase project for Preview if you need to sign in there. [Supabase connection modes](https://supabase.com/docs/guides/database/connecting-to-postgres)

For a multi-pharmacy deployment, set `ERP_PLATFORM_MODE=1`. The platform administrator signs in with `ERP_USERNAME` and `ERP_PASSWORD` and a blank workspace code. They create the pharmacy and its initial owner at `/platform` and share its workspace sign-in link and first password privately. Each pharmacy's accounts and operations are scoped to its workspace. The application uses one private PostgreSQL schema per pharmacy and a separate schema for the platform registry and sign-in accounts. Back up the entire PostgreSQL database so the registry and pharmacy schemas can be restored together.

Enabling platform mode leaves any earlier single-workspace data in the original schema. Existing sessions require fresh sign-in and existing data and accounts do not automatically transfer into newly created pharmacies. Archiving a pharmacy prevents access and preserves its records. To run the original single-workspace deployment, omit `ERP_PLATFORM_MODE`. For platform refill scans, include `workspace=<code>` with the existing cron authorization so each scan runs for one pharmacy.

Set these in Vercel Project Settings → Environment Variables. Keep production values separate from Preview and use a separate empty database for staging.

| Variable | Value |
| --- | --- |
| `ERP_USERNAME` | The owner’s user ID, at least three letters or digits, with `.`, `_`, and `-` also allowed |
| `ERP_PASSWORD` | An owner password you choose, at least 24 characters |
| `ERP_INSTANCE_ID` | A unique and permanent lowercase slug for this client |
| `ERP_PLATFORM_MODE` | Set to `1` for platform administration and multiple pharmacy workspaces |
| `DATABASE_URL` | Supabase **transaction pooler** PostgreSQL URI, stored as sensitive |
| `DATABASE_CA_CERT` | Optional CA certificate in PEM format if your PostgreSQL endpoint needs a custom trusted CA |
| `ERP_ORIGIN` | Optional canonical HTTPS origin. Set it when the workspace should accept writes only on a specific domain. |
| `ERP_UPI_VPA` | Optional store payment address, verified with the client |

Example format using placeholders:

```dotenv
DATABASE_URL=postgresql://postgres.<project-ref>:<encoded-database-password>@<pooler-host>:5432/postgres?sslmode=verify-full
ERP_INSTANCE_ID=pharmacy-one
ERP_USERNAME=owner
ERP_PASSWORD=<owner-password-you-choose>
```

The app connects directly to PostgreSQL and creates its tables in a private schema on first use. It uses its own owner and staff sessions. Supabase publishable, secret, and service-role API keys are unnecessary. Never place database passwords or secret keys in the repository. The application verifies TLS when connecting to a remote database.

Redeploy after configuring the environment. When signed in as owner, open **Staff access** to issue and revoke staff logins. Changing the owner password in Vercel and redeploying invalidates owner sessions created with the previous password. There is no public registration. Staff password resets and access changes end existing sessions for that account. Configure provider-side MFA for remote access before onboarding live staff if required.

The Vercel build downloads a pinned public medicine reference release and generates the read-only SQLite search index on the build machine. Only the catalog API function includes that file. A browser downloads a page of results at a time. The GitHub medicine repository is a build source. Neither staff browsers nor client laptops need the source CSV or the SQLite index.

A new Supabase workspace starts clean. Existing operational records from another database need a separate export and migration. Keep the same deployment ID when updating or restoring the same workspace. Use managed database backups for Supabase, and test an isolated restore before going live. The SQLite backup procedure below applies to self-hosted SQLite instances. [Vercel Git deployments](https://vercel.com/docs/git) · [Supabase database backups](https://supabase.com/docs/guides/platform/backups)

## First-store deployment

Use a Linux VM with Docker Engine, Compose v2 and persistent SSD storage. Start with one app instance per pharmacy. On each host, copy `.env.example` to `.env`, set `ERP_DOMAIN` to the app hostname without a scheme and set a unique `ERP_INSTANCE_ID`. Generate a different app password per client using `openssl rand -hex 24` and restrict the env file with `chmod 600 .env`. Supply the client’s verified `ERP_UPI_VPA` only after confirming the account with them. Keep all secrets out of the source repository.

### Private hosted access with a tunnel

1. Create a tunnel connector on the client’s VM and a self-hosted access application protecting the full hostname, including API paths. Allow only that client’s named staff group and require MFA at the identity provider. Use a separate app policy and tunnel credentials for each client.
2. Use `http://127.0.0.1:3000` as the tunnel’s upstream. Keep inbound HTTP and HTTPS closed at the VM firewall and limit administrative access to the management network. Start the local origin:

```sh
docker compose -f compose.yaml -f compose.tunnel.yaml up -d --build app
docker compose -f compose.yaml -f compose.tunnel.yaml ps
```

3. From an external browser, verify that the application requires an identity login and that a user from another client’s group is denied. Verify the public hostname cannot reach the app by bypassing the access provider. Sign in as the workspace owner with the app credentials you configured, create an individual pilot staff login, and check `/api/health`. Verify the target platform from the client’s network before handing over the URL. [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/) · [Self-hosted access applications](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/)

### Direct HTTPS on a restricted network

The base Compose file includes Caddy for a direct gateway. Use it on a staff VPN or restricted origin with a valid TLS certificate, and configure DNS and a certificate issuance path appropriate to that network.

```sh
docker compose up -d --build
docker compose ps
```

Caddy owns ports 80 and 443, and the app runs on the internal Compose network. An authenticated `/api/health` request returns `{"status":"ready"}`. Keep the store volume between releases. The gateway permits request bodies up to 10 MB. [Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting) · [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https)

The app opens an empty database on first start. Enter the actual business profile in Store Settings, import opening records or receive stock, then install the reviewed reference catalog. A local-LAN deployment is also possible if the pharmacy needs to keep billing during internet outages. Plan how authorized staff will reach that origin and how off-site backups run when connectivity returns.

## Catalog import and updates

Supply a UTF-8 CSV with a header. `name` is required. `composition`, `manufacturer`, `pack` and `barcode` are optional. Keep barcode values as text so leading zeros are preserved. The importer also accepts the public Indian Medicine Dataset column names. Map other vendor fields before import. Exact duplicates across all five fields are collapsed. Keep the source release, usage rights and original export in your records.

```csv
name,composition,manufacturer,pack,barcode
Example product,Example composition,Example manufacturer,10 tablets,0000000123456
```

Local use:

```sh
mkdir -p data
npm run catalog:build -- ./input.csv ./data/reference.sqlite "Licensed supplier export 2026-12"
CATALOG_DB_PATH="$PWD/data/reference.sqlite" npm run dev
```

Docker deployment, using the existing container and its persistent volume:

```sh
docker compose exec -T app sh -c 'umask 077; cat > /tmp/catalog-input.csv' < input.csv
docker compose exec -T app npm run catalog:build -- /tmp/catalog-input.csv /data/reference.sqlite "Licensed supplier export 2026-12"
docker compose exec -T app rm /tmp/catalog-input.csv
```

Build off-peak on large releases or build a file on a staging machine and promote it on the same persistent filesystem. The importer builds a temporary file next to the target, checks file integrity, then renames it into place. An interrupted or invalid build leaves the current release readable. Save a copy of the last approved snapshot before promotion. Successful replacements are used by the next search.

Marg Migration accepts operational stock and master records in CSV or Excel. Use the template for the selected target, compare the preview against the source, and import files in batches of up to 10,000 rows. Catalog releases use the CLI above.

## Backups and release updates

Take an online SQLite snapshot before imports and app releases. Schedule database backups according to the store's recovery window, encrypt and copy them to separate storage, and regularly test restoring to a separate environment.

```sh
snapshot="erp-$(date -u +%Y%m%dT%H%M%SZ).sqlite"
docker compose exec -T app npm run db:backup -- /data/pharmapilot.db "/tmp/$snapshot"
docker compose cp "app:/tmp/$snapshot" "./$snapshot"
docker compose exec -T app rm "/tmp/$snapshot"
sqlite3 "$snapshot" 'PRAGMA integrity_check;'
```

For a tunnel deployment, include both Compose files in the backup commands. Move the verified snapshot to an encrypted, access-controlled destination separate from the VM. Test restores regularly and record the time and totals.

To test a restore without touching the live client database, use a separate Compose project and the same client `ERP_INSTANCE_ID`. Run the following on a staging host without another app bound to port 3000. The destination must be a new volume.

```sh
docker compose -p client-restore -f compose.yaml -f compose.tunnel.yaml \
  run --build --rm --no-deps -T --entrypoint sh app \
  -c 'set -eu; test ! -e /data/pharmapilot.db; umask 077; cat > /data/pharmapilot.db' < verified-backup.sqlite
docker compose -p client-restore -f compose.yaml -f compose.tunnel.yaml up -d app
```

Check readiness and reconcile customer and supplier balances, invoices, and stock with the backup report before promoting any restore. Keep the prior release and snapshot until verification passes. [SQLite snapshot guidance](https://www.sqlite.org/lang_vacuum.html)

The refill scanner is optional. It returns candidates and WhatsApp links without sending messages. Configure `CRON_SECRET` and use the bearer header from a trusted scheduler. The GitHub workflow stays disabled until the repository variable and secret are set. Its output discards the response body because it contains patient information. Enable outreach only after confirming store policy and recipient authorization.
