# PharmaPilot

PharmaPilot is a single-store pharmacy ERP with point of sale, batch inventory, distributor purchases and returns, pharmacy registers, GST reports, customer credit, day closing, and Marg migration.

## Local review

Use Node 24 LTS, version 24.15 or later. Run the following commands from this directory.

```sh
npm ci
mkdir -p data
DATABASE_URL=file:data/store-local.db npm run dev
```

Open [PharmaPilot](http://127.0.0.1:3000). The app initializes an empty database at `data/store-local.db` when it first needs the database. Store Settings takes the pharmacy's actual details. Import store stock through Marg Migration or receive it through Purchases.

A new local database starts empty. Use Store Settings to enter the pharmacy identity, then import the store’s existing stock or create the items and record actual purchases.

```sh
npm test
npm run lint
npm run build
npm audit --omit=dev
```

## Local medicine reference catalog

The local app loads `data/reference.sqlite` when present. The workspace snapshot is built from the public [Indian Medicine Dataset](https://github.com/junioralive/Indian-Medicine-Dataset), with 253,950 distinct records after exact duplicate removal. The importer maps the published brand, composition, manufacturer and pack fields and preserves the discontinued flag. It discards price. A reference product can prefill an inventory draft, where the operator enters the store’s actual units, GST and schedule.

To rebuild from the downloaded source in this workspace:

```sh
npm run catalog:build -- data/indian-medicine-source.csv data/reference.sqlite \
  "Indian Medicine Dataset · public reference snapshot" \
  https://github.com/junioralive/Indian-Medicine-Dataset
```

The downloadable data and SQLite snapshot are local data files. They are excluded from Git and container images. See the deployment runbook for distributing a reviewed catalog independently of app releases.

## Deployment

See [Client rollout and deployment](DEPLOYMENT.md) for separate client instances, named access, backup and restore, and the medicine catalog setup.

For the access gateway, configure `ERP_USERNAME` and `ERP_PASSWORD` and sign in as owner to create staff logins. Vercel uses a Supabase PostgreSQL transaction-pooler URI in `DATABASE_URL` and a unique `ERP_INSTANCE_ID`. Local and Compose installations can use SQLite. See the Vercel section of the deployment guide.
