# ShapeShift Revenue Dashboard

A monorepo containing a dashboard for tracking affiliate revenue from ShapeShift swap providers, with a standalone API backend and React frontend.

## Architecture

This is a **bun monorepo** with two apps:

- **Backend API** (`apps/revenue-api/`) - Hono server deployed to Railway
- **Frontend Dashboard** (`apps/revenue-dashboard/`) - React SPA deployed to Railway

```
shapeshift-revenue-dashboard/
├── apps/
│   ├── revenue-api/         # Backend (Railway)
│   │   ├── src/
│   │   │   ├── affiliateRevenue/  # provider integrations
│   │   │   ├── routes/            # API routes
│   │   │   ├── types.ts           # Shared types
│   │   │   └── server.ts          # Hono server
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── tsup.config.ts
│   │
│   └── revenue-dashboard/   # Frontend (Railway)
│       ├── src/
│       ├── package.json
│       ├── vite.config.ts
│       └── tsconfig.json
│
├── .railway/railway.ts      # Railway infrastructure as code
└── package.json             # Root workspace config
```

## Features

- Total revenue display across all providers
- Daily revenue time-series chart
- Revenue breakdown by service (pie chart + table)
- Date range picker with presets (7, 30, 90 days)
- Dark theme
- DEX provider integrations:
  - Bebop
  - ButterSwap
  - Chainflip
  - deBridge
  - Fynd
  - KyberSwap
  - MayaChain
  - NEAR Intents
  - Portals
  - Relay
  - Symbiosis
  - THORChain
  - 0x (ZRX)

## Tech Stack

### Backend

- Bun runtime
- Hono (HTTP framework)
- TypeScript
- Viem (Ethereum interactions)
- LRU Cache (90-day TTL)

### Frontend

- React 19 + TypeScript
- Vite
- Tailwind CSS v4
- Recharts
- TanStack Query (React Query)

## Local Development

### Prerequisites

- Bun >= 1.3.2

### Setup

```bash
# Install dependencies
bun install

# Copy the API env template
cp apps/revenue-api/.env.example apps/revenue-api/.env

# Edit apps/revenue-api/.env with your API keys
# Required: ACROSS_API_KEY, ALCHEMY_API_KEY, BEBOP_API_KEY, NEAR_INTENTS_API_KEY, RELAY_API_KEY, ZRX_API_KEY
```

### Running Locally

```bash
# Start both backend and frontend in parallel
bun dev

# Or run individually:
bun dev:backend   # Backend on http://localhost:4200
bun dev:frontend  # Frontend on http://localhost:5173
```

The frontend will be available at http://localhost:5173 and will connect to the backend at http://localhost:4200.

### Building

```bash
# Type-check all workspaces
bun type-check

# Lint all code
bun lint
bun lint:fix

# Build everything
bun build

# Build individually
bun build:backend   # Outputs to apps/revenue-api/dist/
bun build:frontend  # Outputs to apps/revenue-dashboard/dist/
```

## Environment Variables

### Backend (Railway)

| Variable               | Description                                                | Required           |
| ---------------------- | ---------------------------------------------------------- | ------------------ |
| `ACROSS_API_KEY`       | API key for Across v1 transfers                            | Yes                |
| `ALCHEMY_API_KEY`      | API key for Alchemy (Fynd, KyberSwap, Portals router logs) | Yes                |
| `BEBOP_API_KEY`        | API key for Bebop trades data                              | Yes                |
| `NEAR_INTENTS_API_KEY` | API key for NEAR Intents explorer                          | Yes                |
| `RELAY_API_KEY`        | API key for Relay requests v3                              | Yes                |
| `ZRX_API_KEY`          | API key for 0x Trade Analytics                             | Yes                |
| `PORT`                 | Server port                                                | No (default: 4200) |

### Frontend (Railway)

`VITE_API_BASE_URL` (backend API URL) is committed in `apps/revenue-dashboard/.env`
(local API default) and `.env.production` (Railway build). Override locally in
`.env.local`, or `.env.production.local` for a local production build.

## API Reference

Both `GET /api/v1/affiliate/revenue` and `GET /api/v1/partner/revenue` accept up to 1,096 inclusive UTC days starting on or after 2014-01-01. Reports ending in the future run through today. Invalid dates, future starts and longer ranges return HTTP 400.

The two endpoints share a rolling one-minute limit of 12 requests per client IP and 60 per API process. Excess requests return HTTP 429 with a `Retry-After` delay in seconds. Railway deployments use the [public proxy's X-Real-IP header](https://docs.railway.com/networking/public-networking/specs-and-limits). Direct deployments use the socket address.

### GET /api/v1/affiliate/revenue

Query parameters:

- `startDate` (required): Start date in YYYY-MM-DD format
- `endDate` (required): End date in YYYY-MM-DD format

Response format:

```json
{
  "totalUsd": 4667.55,
  "byService": {
    "thorchain": 1807.65,
    "zrx": 965.17,
    "mayachain": 234.56,
    "chainflip": 456.78,
    "bebop": 123.45,
    "portals": 345.67,
    "relay": 234.56,
    "butterswap": 123.45,
    "nearintents": 376.26
  },
  "byDate": {
    "2025-11-22": {
      "totalUsd": 123.45,
      "byService": {
        "thorchain": 34.56,
        "mayachain": 12.34,
        "chainflip": 23.45,
        "zrx": 15.67,
        "bebop": 8.9,
        "portals": 10.11,
        "relay": 7.89,
        "butterswap": 3.45,
        "nearintents": 7.08
      }
    }
  },
  "failedProviders": []
}
```

### GET /health

Health check endpoint for Railway.

Response:

```json
{
  "status": "ok",
  "timestamp": "2025-12-29T12:00:00.000Z"
}
```

## Deployment

Both apps deploy from `main` to the `production` environment of the Railway
`revenue-dashboard` project, declared in [`.railway/railway.ts`](.railway/railway.ts):
`revenue-api` at `api.revenue.shapeshift.com` and `revenue-dashboard` (static SPA) at
`revenue.shapeshift.com`.

The `Railway Config` workflow runs `railway config apply` on every push to `main`.
Service variables and custom domains are managed in the Railway dashboard, not in
`.railway/railway.ts`. The `revenue-dashboard` service needs
`RAILPACK_SPA_OUTPUT_DIR=apps/revenue-dashboard/dist`.

Preview changes locally before merging:

```bash
RAILWAY_PROJECT_ID=bf0da271-8ade-422a-befa-04fa87f2f809 railway config plan --environment production
```

## Project Structure

### Backend (`apps/revenue-api/`)

- `src/server.ts` - Hono server entry point with CORS and error handling
- `src/routes/affiliateRevenue.ts` - Main API route with date validation
- `src/types.ts` - TypeScript types for API responses
- `src/affiliateRevenue/` - Revenue tracking implementations:
  - `bebop/` - Bebop trades integration
  - `butterswap/` - ButterSwap integration
  - `chainflip/` - Chainflip integration
  - `mayachain/` - MayaChain integration
  - `nearIntents/` - NEAR Intents integration
  - `portals/` - Portals integration
  - `relay/` - Relay integration
  - `thorchain/` - THORChain integration
  - `zrx/` - 0x integration
  - `cache.ts` - LRU caching layer
  - `constants.ts` - Shared constants
  - `index.ts` - Main AffiliateRevenue class

### Frontend (`apps/revenue-dashboard/`)

- `src/App.tsx` - Main application component
- `src/components/` - React components
  - `DateRangeSelector.tsx` - Date picker with presets
  - `RevenueCard.tsx` - Total revenue display
  - `RevenueByService.tsx` - Service breakdown table
  - `RevenueTimeSeries.tsx` - Daily revenue chart
  - `ServicePieChart.tsx` - Service distribution chart
- `src/api/` - API client and mock data
- `src/types.ts` - TypeScript types

## License

MIT
